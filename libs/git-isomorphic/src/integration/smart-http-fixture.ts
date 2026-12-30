import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Run one Git CLI command, resolving trimmed stdout or rejecting with stderr. */
function git(args: readonly string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...args], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else
        reject(
          new Error(`git ${args.join(' ')} exited ${code}: ${stderr.trim()}`),
        );
    });
  });
}

/** Fail fast with the documented prerequisite when the system Git is missing. */
function assertGitAvailable(): void {
  const probe = spawnSync('git', ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    throw new Error(
      'The integration tests require the system Git (git http-backend). ' +
        'Install Git on the host and re-run the integration tests.',
    );
  }
}

interface CgiResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** Split a CGI script output into status, headers and body. */
function parseCgiOutput(output: Buffer): CgiResponse {
  let separator = output.indexOf('\r\n\r\n');
  let separatorLength = 4;
  if (separator === -1) {
    separator = output.indexOf('\n\n');
    separatorLength = 2;
  }
  if (separator === -1) {
    throw new Error('git http-backend produced no CGI header block');
  }
  const headerText = output.subarray(0, separator).toString('latin1');
  const body = output.subarray(separator + separatorLength);
  const headers: Record<string, string> = {};
  let status = 200;
  for (const line of headerText.split(/\r?\n/)) {
    const index = line.indexOf(':');
    if (index === -1) continue;
    const key = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    if (key === 'status') status = Number.parseInt(value, 10);
    else headers[key] = value;
  }
  return { status, headers, body };
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How long stop() waits for a SIGTERM'd CGI child before escalating. */
const CHILD_EXIT_TIMEOUT_MS = 5_000;
/** Bounded wait for pending request handlers to drain during stop(). */
const HANDLER_DRAIN_TIMEOUT_MS = 2_000;
const HANDLER_DRAIN_POLL_MS = 50;
/** Extra CONTENT_LENGTH declared by the hangCgiChild test hook. */
const HANG_EXTRA_BYTES = 1_024;

interface TrackedChild {
  child: ChildProcess;
  exited: Promise<void>;
}

type InjectionStep = 'server-close' | 'remove-root' | 'kill-child';

/**
 * Test-only deferred phase gate: a handshake point that signals when it has
 * been reached and pauses until the test releases it. Lets cleanup tests
 * prove exact phases deterministically, with no sleeps or polling.
 */
export class PhaseGate {
  private reachedResolve!: () => void;
  private releaseResolve!: () => void;
  private released = false;
  /** Resolves when the hook point has been reached. */
  readonly reached: Promise<void>;
  /** Resolves when the test releases the hook point. */
  readonly release: Promise<void>;

  constructor() {
    this.reached = new Promise<void>((resolve) => {
      this.reachedResolve = resolve;
    });
    this.release = new Promise<void>((resolve) => {
      this.releaseResolve = resolve;
    });
  }

  /** Signal that the hook point has been reached. */
  markReached(): void {
    this.reachedResolve();
  }

  /** Pause until the test releases this gate. */
  async waitReleased(): Promise<void> {
    await this.release;
  }

  /** Release the hook point (idempotent). */
  releaseNow(): void {
    if (!this.released) {
      this.released = true;
      this.releaseResolve();
    }
  }
}

/** Test-only handshake points exposed by the fixture. */
export interface SmartHttpFixtureHooks {
  /** Handler pause immediately before the quiesce (stopping) check. */
  readonly beforeQuiesceCheck?: PhaseGate;
  /** Handler pause immediately after the quiesce check has passed. */
  readonly afterQuiesceCheck?: PhaseGate;
  /** stop() pause immediately after the first kill pass. */
  readonly afterFirstKillPass?: PhaseGate;
  /** Signal-only hook fired immediately after children.add(tracked). */
  readonly afterChildRegistered?: PhaseGate;
}

/** Signal a gate and, when configured, pause until the test releases it. */
async function pauseAt(gate: PhaseGate | undefined): Promise<void> {
  if (!gate) return;
  gate.markReached();
  await gate.waitReleased();
}

export interface SmartHttpFixtureOptions {
  /**
   * Test-only failure injection: the named cleanup step throws throughout the
   * first stop() attempt only, proving failure aggregation and retryability.
   */
  readonly injectCleanupFailure?: InjectionStep;
  /** Test-only: fail after the ephemeral server starts, then exercise cleanup. */
  readonly injectStartupFailure?: 'after-listen';
  /**
   * Test-only: POST CGI children declare a larger CONTENT_LENGTH than the
   * body sent and keep stdin open, so the child blocks reading and stays
   * alive until stop() terminates it.
   */
  readonly hangCgiChild?: boolean;
  /** Test-only: emit a stdin error immediately before writing the CGI body. */
  readonly injectStdinError?: 'EPIPE' | 'EINVAL';
  /** Test-only: emit the injected error asynchronously just after end/write. */
  readonly injectStdinErrorTiming?: 'before-write' | 'during-end';
  /** Test-only deferred phase gates for deterministic cleanup tests. */
  readonly hooks?: SmartHttpFixtureHooks;
}

export interface SmartHttpFixture {
  /** Temporary root holding every repository of this fixture. */
  readonly rootDir: string;
  /** The bare remote repository served over Smart HTTP. */
  readonly remoteDir: string;
  /** The seed working repository used to advance the remote with the Git CLI. */
  readonly seedDir: string;
  /** The Smart HTTP URL of the bare remote on the ephemeral localhost port. */
  readonly url: string;
  /** Number of CGI children currently alive and tracked. */
  readonly activeChildren: number;
  /** Number of request handlers currently in flight. */
  readonly activeHandlers: number;
  /** Total number of CGI children spawned since start. */
  readonly spawnedChildren: number;
  /** Run one Git CLI command inside the bare remote repository. */
  remoteGit(args: readonly string[]): Promise<string>;
  /** Commit and push one file change from the seed repository; resolves the new oid. */
  seedCommit(
    filename: string,
    content: string,
    message: string,
  ): Promise<string>;
  /** Resolve a ref inside the bare remote repository. */
  remoteOid(ref: string): Promise<string>;
  /**
   * Quiesce the server, terminate tracked CGI children, drain pending request
   * handlers, re-check for late-registered children, then delete every
   * temporary repository. Failure-atomic and retryable: every step is
   * attempted, failures are aggregated and thrown as an AggregateError, and
   * the stopped state is latched only after a fully successful cleanup, so a
   * failed stop() can be retried. Idempotent after success.
   */
  stop(): Promise<void>;
}

/**
 * Start a disposable Smart HTTP remote: a bare repository seeded with one
 * commit, served by `git http-backend` behind a local CGI gateway bound to an
 * ephemeral localhost port. No external network or developer credential is
 * used. Requires the system Git (documented prerequisite).
 */
export async function startSmartHttpFixture(
  options: SmartHttpFixtureOptions = {},
): Promise<SmartHttpFixture> {
  assertGitAvailable();
  const rootDir = await mkdtemp(join(tmpdir(), 'git-isomorphic-fixture-'));
  const remoteDir = join(rootDir, 'remote.git');
  const seedDir = join(rootDir, 'seed');
  const sockets = new Set<Socket>();
  const children = new Set<TrackedChild>();
  const handlers = new Set<Promise<void>>();
  let spawnCount = 0;
  let server: Server | undefined;
  let closePromise: Promise<void> | undefined;
  let serverClosed = false;
  let rootRemoved = false;
  let stopping = false;
  let stopped = false;

  // One-shot test-only failure injection, snapshotted per stop() attempt.
  let pendingInjection = options.injectCleanupFailure;

  const stop = async (): Promise<void> => {
    if (stopped) return;
    // The injection applies to every step invocation within this stop()
    // attempt only; a retry sees no injection.
    const attemptInjection = pendingInjection;
    pendingInjection = undefined;
    const injected = (step: InjectionStep): boolean =>
      attemptInjection === step;

    // Quiesce immediately: no new CGI spawns from this point on.
    stopping = true;
    const failures: unknown[] = [];

    const killChildren = async (): Promise<void> => {
      await Promise.allSettled(
        [...children].map(async (tracked) => {
          try {
            if (injected('kill-child')) {
              throw new Error('injected cleanup failure: kill-child');
            }
            tracked.child.kill('SIGTERM');
          } catch (err) {
            // A failed kill leaves the child tracked (and un-awaited) so a
            // later pass — the safety net or a retry — can terminate it.
            failures.push(err);
            return;
          }
          const outcome = await Promise.race([
            tracked.exited.then(() => 'exited' as const),
            sleep(CHILD_EXIT_TIMEOUT_MS).then(() => 'timeout' as const),
          ]);
          if (outcome === 'timeout') {
            failures.push(
              new Error(
                `CGI child did not exit after SIGTERM within ${CHILD_EXIT_TIMEOUT_MS}ms`,
              ),
            );
            try {
              tracked.child.kill('SIGKILL');
            } catch (err) {
              failures.push(err);
            }
          }
        }),
      );
    };

    // 1. Quiesce the HTTP server: no new connections, destroy existing
    //    sockets, at most once physically.
    const bound = server;
    if (bound && !serverClosed) {
      try {
        closePromise ??= new Promise<void>((resolve, reject) => {
          bound.close((err) => {
            serverClosed = true;
            if (injected('server-close')) {
              reject(new Error('injected cleanup failure: server-close'));
            } else if (err) {
              reject(err);
            } else {
              resolve();
            }
          });
        });
        for (const socket of sockets) socket.destroy();
        await closePromise;
      } catch (err) {
        failures.push(err);
      }
    }

    // 2. Terminate current children. Children are killed BEFORE draining
    //    handlers so a handler waiting on its child cannot deadlock stop().
    await killChildren();
    if (options.hooks?.afterFirstKillPass) {
      // Test-only pause: the test releases the handler to spawn a late child
      // only after this first kill pass has definitely run.
      await pauseAt(options.hooks.afterFirstKillPass);
    }

    // 3. Drain pending request handlers, bounded: sockets are destroyed and
    //    children are dead, so handlers cannot block indefinitely on them.
    const drainStart = Date.now();
    while (
      handlers.size > 0 &&
      Date.now() - drainStart < HANDLER_DRAIN_TIMEOUT_MS
    ) {
      await Promise.race([
        Promise.allSettled([...handlers]),
        sleep(HANDLER_DRAIN_POLL_MS),
      ]);
    }
    if (handlers.size > 0) {
      failures.push(
        new Error(
          `${handlers.size} request handler(s) did not drain within ${HANDLER_DRAIN_TIMEOUT_MS}ms`,
        ),
      );
    }

    // 4. Safety net: re-check for children registered late (after the first
    //    snapshot) and terminate them before root removal and latching.
    await killChildren();

    // 5. Remove the temporary root.
    if (!rootRemoved) {
      try {
        if (injected('remove-root')) {
          throw new Error('injected cleanup failure: remove-root');
        }
        await rm(rootDir, { recursive: true, force: true });
        rootRemoved = true;
      } catch (err) {
        failures.push(err);
      }
    }

    if (failures.length > 0) {
      throw new AggregateError(failures, 'Smart HTTP fixture cleanup failed');
    }
    // Latch only after a fully successful cleanup so a failed stop() can be
    // retried.
    stopped = true;
  };

  try {
    // Bare remote with receive-pack enabled for pushes and HEAD on main.
    await git(['init', '--bare', '--initial-branch=main', remoteDir]);
    await git(['-C', remoteDir, 'config', 'http.receivepack', 'true']);
    // Seed working repository pushing the initial commit over the local transport.
    await git(['init', '--initial-branch=main', seedDir]);
    await git(['-C', seedDir, 'config', 'user.name', 'Fixture Seed']);
    await git(['-C', seedDir, 'config', 'user.email', 'fixture@localhost']);
    await writeFile(join(seedDir, 'README.md'), '# Fixture\n');
    await git(['-C', seedDir, 'add', 'README.md']);
    await git(['-C', seedDir, 'commit', '-m', 'Initial fixture commit']);
    await git(['-C', seedDir, 'remote', 'add', 'origin', remoteDir]);
    await git(['-C', seedDir, 'push', 'origin', 'main']);

    const httpServer = createServer((req, res) => {
      const handler = (async () => {
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          // Buffer the request body so the CGI always receives a
          // CONTENT_LENGTH, whatever transfer encoding the client used.
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const requestBody = Buffer.concat(chunks);
          if (options.hooks?.beforeQuiesceCheck) {
            await pauseAt(options.hooks.beforeQuiesceCheck);
          }
          // Quiesce check: never spawn a new CGI child once stop() began.
          if (stopping) {
            if (!res.destroyed) {
              res.writeHead(503).end('fixture stopping');
            }
            return;
          }
          if (options.hooks?.afterQuiesceCheck) {
            // Race window on purpose: stop() may begin during this pause and
            // the child registers late — the stop() safety net must get it.
            await pauseAt(options.hooks.afterQuiesceCheck);
          }
          // Test-only hang: declare more bytes than sent and hold stdin open
          // so the CGI child blocks reading until stop() kills it.
          const hang = options.hangCgiChild === true && req.method === 'POST';
          const child = spawn('git', ['http-backend'], {
            env: {
              ...process.env,
              GIT_PROJECT_ROOT: rootDir,
              GIT_HTTP_EXPORT_ALL: '1',
              GATEWAY_INTERFACE: 'CGI/1.1',
              SERVER_SOFTWARE: 'git-isomorphic-fixture',
              SERVER_PROTOCOL: 'HTTP/1.1',
              REMOTE_ADDR: '127.0.0.1',
              REQUEST_METHOD: req.method ?? 'GET',
              PATH_INFO: url.pathname,
              QUERY_STRING: url.search.replace(/^\?/, ''),
              CONTENT_TYPE: req.headers['content-type'] ?? '',
              CONTENT_LENGTH: String(
                requestBody.length + (hang ? HANG_EXTRA_BYTES : 0),
              ),
            },
          });
          spawnCount += 1;
          const tracked: TrackedChild = { child, exited: Promise.resolve() };
          tracked.exited = new Promise<void>((resolve) => {
            child.once('close', () => {
              children.delete(tracked);
              resolve();
            });
          });
          children.add(tracked);
          options.hooks?.afterChildRegistered?.markReached();
          const output: Buffer[] = [];
          let stderr = '';
          let responded = false;
          child.stdout.on('data', (chunk: Buffer) => output.push(chunk));
          child.stderr.on(
            'data',
            (chunk: Buffer) => (stderr += chunk.toString()),
          );
          child.on('error', (err) => {
            if (responded || res.destroyed) return;
            responded = true;
            res.writeHead(500).end(String(err));
          });
          child.on('close', () => {
            if (responded || res.destroyed) return;
            responded = true;
            try {
              const cgi = parseCgiOutput(Buffer.concat(output));
              res.writeHead(cgi.status, cgi.headers);
              res.end(cgi.body);
            } catch (err) {
              if (res.destroyed) return;
              res
                .writeHead(500)
                .end(`fixture CGI failure: ${String(err)} ${stderr}`);
            }
          });
          child.stdin.on('error', (err: NodeJS.ErrnoException) => {
            // The CGI child can close stdin while its response is completing.
            // Its close handler owns the HTTP result; consume the expected
            // disconnect instead of raising an uncaught exception later.
            if (err.code === 'EPIPE') return;
            if (responded || res.destroyed) return;
            responded = true;
            try {
              if (!res.headersSent) res.writeHead(500);
              res.end(`fixture CGI stdin failure: ${String(err)}`);
            } catch {
              // Best effort: the socket is already gone.
            }
          });
          const emitInjectedStdinError = () => {
            if (!options.injectStdinError) return;
            const error = Object.assign(
              new Error(`injected stdin ${options.injectStdinError}`),
              { code: options.injectStdinError },
            );
            child.stdin.emit('error', error);
          };
          const writeBody = () => {
            if (hang) {
              child.stdin.write(requestBody);
            } else {
              child.stdin.end(requestBody);
            }
          };
          if (options.injectStdinErrorTiming === 'during-end') {
            writeBody();
            // Run after end()/write() has started, but before I/O callbacks
            // can settle the CGI response: this exercises the real race path.
            queueMicrotask(emitInjectedStdinError);
          } else {
            emitInjectedStdinError();
            writeBody();
          }
        } catch (err) {
          try {
            if (!res.destroyed) {
              if (!res.headersSent) res.writeHead(500);
              res.end(String(err));
            }
          } catch {
            // Best effort: the socket is already gone.
          }
        }
      })();
      handlers.add(handler);
      void handler.then(
        () => handlers.delete(handler),
        () => handlers.delete(handler),
      );
    });
    httpServer.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    server = httpServer;
    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = httpServer.address() as AddressInfo;
    if (options.injectStartupFailure === 'after-listen') {
      throw new Error('injected startup failure');
    }

    return {
      rootDir,
      remoteDir,
      seedDir,
      url: `http://127.0.0.1:${port}/remote.git`,
      get activeChildren() {
        return children.size;
      },
      get activeHandlers() {
        return handlers.size;
      },
      get spawnedChildren() {
        return spawnCount;
      },
      remoteGit: (args) => git(['-C', remoteDir, ...args]),
      async seedCommit(filename, content, message) {
        await writeFile(join(seedDir, filename), content);
        await git(['-C', seedDir, 'add', filename]);
        await git(['-C', seedDir, 'commit', '-m', message]);
        await git(['-C', seedDir, 'push', 'origin', 'main']);
        return git(['-C', seedDir, 'rev-parse', 'HEAD']);
      },
      remoteOid: (ref) => git(['-C', remoteDir, 'rev-parse', ref]),
      stop,
    };
  } catch (err) {
    // Attempt every cleanup step and preserve both sides of a combined
    // startup+cleanup failure instead of masking either one.
    const [cleanup] = await Promise.allSettled([stop()]);
    if (cleanup.status === 'rejected') {
      const reason = cleanup.reason as unknown;
      const cleanupErrors =
        reason instanceof AggregateError ? reason.errors : [reason];
      throw new AggregateError(
        [err, ...cleanupErrors],
        'Smart HTTP fixture startup and cleanup failed',
      );
    }
    throw err;
  }
}
