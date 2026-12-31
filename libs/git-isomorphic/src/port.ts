import {
  emitDiagnostic,
  GitPort,
  type Commit,
  type CommitAuthor,
  type Credentials,
  type DiagnosticObserver,
  type FetchOptions,
  type RemoteCommandOptions,
  type ServerRef,
  type StatusRow,
} from '@anthonypena/git-core';
import git from 'isomorphic-git';
import type { HttpClient } from 'isomorphic-git';
import { toGitError } from './errors';

/**
 * A promises-style filesystem function as probed by isomorphic-git. The
 * `never[]` parameter list makes any concrete implementation assignable
 * without `any`, and the port never calls these functions itself — it only
 * hands the client to isomorphic-git.
 */
export type GitFsFunction = (...args: never[]) => Promise<unknown>;

/**
 * Structural promises-style filesystem client accepted by the port factory.
 * It is assignable to isomorphic-git's own `FsClient` and easy to satisfy
 * from Expo, Node or React Native filesystems, so consumers never need an
 * `as never` cast to compose the port.
 */
export interface GitFsClient {
  readonly promises: {
    readonly readFile: GitFsFunction;
    readonly writeFile: GitFsFunction;
    readonly unlink: GitFsFunction;
    readonly readdir: GitFsFunction;
    readonly mkdir: GitFsFunction;
    readonly rmdir: GitFsFunction;
    readonly stat: GitFsFunction;
    readonly lstat: GitFsFunction;
    readonly readlink?: GitFsFunction;
    readonly symlink?: GitFsFunction;
    readonly chmod?: GitFsFunction;
  };
  /**
   * Optional operation-scoped diagnostic redaction. Implementations return a
   * lightweight client sharing their underlying I/O, with the supplied secret
   * values redacted from diagnostics emitted during that operation.
   */
  readonly withDiagnosticSecrets?: (secrets: readonly string[]) => GitFsClient;
}

type SecretScoped<T> = {
  readonly withDiagnosticSecrets?: (secrets: readonly string[]) => T;
};

type OperationClients = {
  readonly fs: GitFsClient;
  readonly http: HttpClient;
};

/** Scope redaction without mutable global state, so concurrent operations stay isolated. */
function withOperationSecrets<T>(client: T, secrets: readonly string[]): T {
  if (secrets.length === 0) return client;
  const scoped = (client as T & SecretScoped<T>).withDiagnosticSecrets;
  return typeof scoped === 'function' ? scoped.call(client, secrets) : client;
}

export interface GitPortFactoryOptions {
  /** Promises-style filesystem, structurally compatible with isomorphic-git. */
  readonly fs: GitFsClient;
  /** HTTP client used by every remote operation (plain or traced). */
  readonly http: HttpClient;
  /** Worktree directory passed as `dir` to every repository-local isomorphic-git call (`listServerRefs` is HTTP-only). */
  readonly dir: string;
  /** Git directory passed as `gitdir` to every repository-local isomorphic-git call (`listServerRefs` is HTTP-only). */
  readonly gitdir: string;
  /** Default remote name; per-call `remoteName` options override it. */
  readonly remoteName: string;
  /** Diagnostic namespace attached to every emitted entry. */
  readonly namespace: string;
  /** Optional observer receiving the structured failure entries. */
  readonly diagnostics?: DiagnosticObserver;
}

/**
 * The git-core {@link GitPort} plus the generic worktree listing and
 * path-filtered history primitives that only depend on Git operations.
 */
export interface IsomorphicGitPort extends GitPort {
  /** Files of the checked-out worktree, as repository-relative paths. */
  listWorkFiles(): Promise<string[]>;
  /**
   * Commit walk from a ref, newest first, restricted to the commits touching
   * `pathPrefix` (a directory prefix like `books/`; empty = every commit).
   */
  logPath(ref: string, pathPrefix: string): Promise<Commit[]>;
}

/**
 * GitPort over isomorphic-git with every repository identity injected. The
 * bare repo lives in `gitdir`; the working tree is checked out in `dir`.
 * This port only executes primitives — every workflow (default-branch
 * detection, pull --rebase, commit-and-sync) lives in `@anthonypena/git-core`
 * — and translates raw isomorphic-git errors into git-core `GitError`s.
 *
 * Always pass both `dir` and `gitdir` to every repository-local isomorphic-git
 * call — omitting `gitdir` silently reads `dir/.git` and was the source of real
 * bugs. (`listServerRefs` is HTTP-only and takes no repository directories.)
 */
class IsomorphicGitPortImpl extends GitPort implements IsomorphicGitPort {
  private readonly fs: GitFsClient;
  private readonly http: HttpClient;
  private readonly dir: string;
  private readonly gitdir: string;
  private readonly remoteName: string;
  private readonly namespace: string;
  private readonly diagnostics?: DiagnosticObserver;

  constructor(options: GitPortFactoryOptions) {
    super();
    this.fs = options.fs;
    this.http = options.http;
    this.dir = options.dir;
    this.gitdir = options.gitdir;
    this.remoteName = options.remoteName;
    this.namespace = options.namespace;
    this.diagnostics = options.diagnostics;
  }

  /**
   * Run one git operation with operation-scoped filesystem/HTTP clients. The
   * same credential values redact this operation's own failure diagnostic and
   * any diagnostics emitted by scoped clients, without shared mutable state.
   * Raw failures are converted onto a git-core `GitError` exactly once.
   */
  private async op<T>(
    scope: string,
    fn: (clients: OperationClients) => Promise<T>,
    secrets: readonly string[] = [],
  ): Promise<T> {
    try {
      return await fn({
        fs: withOperationSecrets(this.fs, secrets),
        http: withOperationSecrets(this.http, secrets),
      });
    } catch (err) {
      emitDiagnostic(
        { namespace: this.namespace, diagnostics: this.diagnostics },
        { level: 'error', scope, message: 'operation failed', error: err },
        secrets,
      );
      throw toGitError(err);
    }
  }

  private onAuth(
    creds: Credentials,
  ): () => { username: string; password: string } {
    return () => ({ username: creds.username, password: creds.password });
  }

  /**
   * Both supplied credential values are redaction secrets for serialized
   * failure diagnostics — never only the password. Empty values are filtered
   * out so they cannot over-redact unrelated text.
   */
  private secretsOf(creds: Credentials): readonly string[] {
    return [creds.username, creds.password].filter((value) => value.length > 0);
  }

  /** Resolve the per-call remote override against the factory default. */
  private remoteOf(options?: RemoteCommandOptions): string {
    return options?.remoteName ?? this.remoteName;
  }

  override listServerRefs(
    url: string,
    creds: Credentials,
  ): Promise<ServerRef[]> {
    return this.op(
      'git.listServerRefs',
      ({ http }) =>
        git.listServerRefs({
          http,
          url,
          onAuth: this.onAuth(creds),
          protocolVersion: 1,
        }),
      this.secretsOf(creds),
    );
  }

  override initRepo(defaultBranch: string): Promise<void> {
    return this.op('git.initRepo', ({ fs }) =>
      git.init({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        defaultBranch,
      }),
    );
  }

  override addRemote(
    url: string,
    options?: RemoteCommandOptions,
  ): Promise<void> {
    return this.op('git.addRemote', ({ fs }) =>
      git.addRemote({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        remote: this.remoteOf(options),
        url,
      }),
    );
  }

  override fetch(
    ref: string,
    creds: Credentials,
    options?: FetchOptions,
  ): Promise<void> {
    return this.op(
      'git.fetch',
      async ({ fs, http }) => {
        await git.fetch({
          fs,
          http,
          dir: this.dir,
          gitdir: this.gitdir,
          remote: this.remoteOf(options),
          ref,
          singleBranch: true,
          ...(options?.tags === undefined ? {} : { tags: options.tags }),
          onAuth: this.onAuth(creds),
        });
      },
      this.secretsOf(creds),
    );
  }

  override push(
    ref: string,
    creds: Credentials,
    options?: RemoteCommandOptions,
  ): Promise<void> {
    return this.op(
      'git.push',
      async ({ fs, http }) => {
        await git.push({
          fs,
          http,
          dir: this.dir,
          gitdir: this.gitdir,
          remote: this.remoteOf(options),
          ref,
          onAuth: this.onAuth(creds),
        });
      },
      this.secretsOf(creds),
    );
  }

  override listRefs(filepath: string): Promise<string[]> {
    return this.op('git.listRefs', ({ fs }) =>
      git.listRefs({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        filepath,
      }),
    );
  }

  override resolveRef(ref: string): Promise<string> {
    return this.op('git.resolveRef', ({ fs }) =>
      git.resolveRef({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        ref,
      }),
    );
  }

  override async resolveRefOrNull(ref: string): Promise<string | null> {
    // The one explicitly nullable lookup: a missing ref is normal control
    // flow, so it bypasses the operation wrapper (no failure diagnostic)
    // and swallows every resolution error into null.
    try {
      return await git.resolveRef({
        fs: this.fs,
        dir: this.dir,
        gitdir: this.gitdir,
        ref,
      });
    } catch {
      return null;
    }
  }

  override writeRef(
    ref: string,
    value: string,
    options?: { readonly symbolic?: boolean; readonly force?: boolean },
  ): Promise<void> {
    return this.op('git.writeRef', ({ fs }) =>
      git.writeRef({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        ref,
        value,
        symbolic: options?.symbolic,
        force: options?.force,
      }),
    );
  }

  override checkout(ref: string): Promise<void> {
    return this.op('git.checkout', ({ fs }) =>
      git.checkout({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        ref,
        force: true,
      }),
    );
  }

  override async currentBranch(): Promise<string | null> {
    // A detached or unborn HEAD normalizes to null; real failures still
    // surface through the operation wrapper.
    return (
      (await this.op('git.currentBranch', ({ fs }) =>
        git.currentBranch({
          fs,
          dir: this.dir,
          gitdir: this.gitdir,
          fullname: false,
        }),
      )) ?? null
    );
  }

  override findMergeBase(oids: readonly [string, string]): Promise<string[]> {
    return this.op('git.findMergeBase', ({ fs }) =>
      git.findMergeBase({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        oids: [...oids],
      }),
    );
  }

  override log(ref: string): Promise<Commit[]> {
    return this.op('git.log', async ({ fs }) => {
      const entries = await git.log({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        ref,
      });
      return entries.map((c) => ({
        oid: c.oid,
        committedAt: c.commit.committer.timestamp * 1000,
        message: c.commit.message.trim(),
      }));
    });
  }

  logPath(ref: string, pathPrefix: string): Promise<Commit[]> {
    return this.op('git.logPath', async ({ fs }) => {
      const entries = await git.log({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        ref,
        ...(pathPrefix ? { filepath: pathPrefix.replace(/\/$/, '') } : {}),
      });
      return entries.map((c) => ({
        oid: c.oid,
        committedAt: c.commit.committer.timestamp * 1000,
        message: c.commit.message.trim(),
      }));
    });
  }

  override cherryPick(oid: string): Promise<void> {
    return this.op('git.cherryPick', async ({ fs }) => {
      const repo = { fs, dir: this.dir, gitdir: this.gitdir };
      const configuredName = (await git.getConfig({
        ...repo,
        path: 'user.name',
      })) as string | undefined;
      if (configuredName !== undefined) {
        await git.cherryPick({ ...repo, oid });
        return;
      }

      const { commit } = await git.readCommit({ ...repo, oid });
      const configuredEmail = (await git.getConfig({
        ...repo,
        path: 'user.email',
      })) as string | undefined;
      await git.cherryPick({
        ...repo,
        oid,
        committer: {
          name: commit.committer.name,
          email: configuredEmail ?? commit.committer.email,
        },
      });
    });
  }

  override statusMatrix(): Promise<StatusRow[]> {
    return this.op(
      'git.statusMatrix',
      ({ fs }) =>
        git.statusMatrix({
          fs,
          dir: this.dir,
          gitdir: this.gitdir,
        }) as Promise<StatusRow[]>,
    );
  }

  override addFile(filepath: string): Promise<void> {
    return this.op('git.addFile', ({ fs }) =>
      git.add({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        filepath,
      }),
    );
  }

  override removeFile(filepath: string): Promise<void> {
    return this.op('git.removeFile', ({ fs }) =>
      git.remove({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        filepath,
      }),
    );
  }

  override commit(message: string, author: CommitAuthor): Promise<void> {
    return this.op('git.commit', async ({ fs }) => {
      await git.commit({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
        message,
        author,
      });
    });
  }

  listWorkFiles(): Promise<string[]> {
    return this.op('git.listWorkFiles', ({ fs }) =>
      git.listFiles({
        fs,
        dir: this.dir,
        gitdir: this.gitdir,
      }),
    );
  }
}

/**
 * Create a {@link IsomorphicGitPort} over the supplied filesystem, HTTP
 * client and repository identity. No singleton is exported; composition and
 * lifetime belong to the consumer. Combine with {@link createTracedHttp} to
 * add redacted HTTP diagnostics to the supplied client.
 */
export function createGitPort(
  options: GitPortFactoryOptions,
): IsomorphicGitPort {
  return new IsomorphicGitPortImpl(options);
}
