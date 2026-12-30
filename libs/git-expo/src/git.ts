/**
 * `@anthonypena/git-expo/git` — the composed Expo Git port.
 *
 * The factory requires the caller's repository identity (document directory,
 * repository directory name, default remote name, diagnostic namespace) and
 * accepts an optional LegacyFS API, HTTP client and observer. The Expo
 * legacy filesystem and the Smart HTTP web client defaults exist only inside
 * this Expo entry point; no singleton is exported and no application identity
 * is hardcoded.
 *
 * Every Git primitive is delegated to a `git-isomorphic` structural port
 * built with the same filesystem, directories, HTTP, remote and diagnostics
 * configuration — no Git algorithm is duplicated here. The composed object
 * only adds the Expo sandbox reset and worktree file/directory operations.
 */
import {
  GitPort,
  type Commit,
  type CommitAuthor,
  type Credentials,
  type DiagnosticOptions,
  type FetchOptions,
  type RemoteCommandOptions,
  type ServerRef,
  type StatusRow,
} from '@anthonypena/git-core';
import {
  createGitPort,
  createTracedHttp,
  toGitError,
  type IsomorphicGitPort,
} from '@anthonypena/git-isomorphic';
import type { HttpClient } from 'isomorphic-git';
import httpWeb from 'isomorphic-git/http/web';
import { createPaths, type ExpoPaths } from './paths';
import {
  createExpoFsClient,
  deleteExpoIdempotent,
  ensureExpoDirectory,
  type LegacyFileSystem,
} from './fs';

/**
 * The composed Expo Git port: the full `git-isomorphic` structural port plus
 * the Expo sandbox reset and worktree file/directory operations.
 */
export interface ExpoGitPort extends IsomorphicGitPort {
  /** Recreate the sandbox: repository parent, then empty Git and worktree directories. */
  resetSandbox(): Promise<void>;
  /** Raw UTF-8 content of a worktree file (repo-relative), or `null` on any failure. */
  readWorkFile(rel: string): Promise<string | null>;
  /** Overwrite a worktree file (repo-relative) with UTF-8 content; no implicit parent creation. */
  writeWorkFile(rel: string, content: string): Promise<void>;
  /** Create a directory inside the worktree (repo-relative), parents included. */
  makeWorkDir(rel: string): Promise<void>;
}

export interface ExpoGitPortOptions extends DiagnosticOptions {
  /**
   * The Expo document directory URI, exactly as `expo-file-system/legacy`
   * provides it. Required so the caller makes the environment explicit; may
   * be `undefined`/empty for the documented empty-directory fallback.
   */
  readonly documentDirectory: string | null | undefined;
  /** Repository directory name inside the document directory (required). */
  readonly repoDirName: string;
  /** Default remote name for every remote operation (required). */
  readonly remoteName: string;
  /** Bare Git directory name. Defaults to `repo.git`. */
  readonly gitDirName?: string;
  /** Worktree directory name. Defaults to `work`. */
  readonly workDirName?: string;
  /**
   * LegacyFS-compatible API. Defaults to `expo-file-system/legacy`, loaded
   * lazily only when omitted.
   */
  readonly legacyFs?: LegacyFileSystem;
  /**
   * HTTP client for remote operations. Defaults to a traced
   * `isomorphic-git/http/web` client inside this Expo entry point.
   */
  readonly http?: HttpClient;
  /**
   * @internal Test seam: optional OVERRIDES for the built-in Expo entry-point
   * default loaders, so tests can verify the lazy defaults without loading the
   * real Expo module under bare Node. The built-in defaults are
   * `defaultLegacyFsLoader` (which loads `expo-file-system/legacy`) and a
   * traced `isomorphic-git/http/web` client; this seam merely substitutes them
   * and is not itself the default. Both defaults exist only inside this Expo
   * subpath.
   */
  readonly defaults?: ExpoGitPortDefaults;
}

/**
 * @internal Optional overrides for the built-in default loaders (see
 * {@link ExpoGitPortOptions.defaults}); not themselves the defaults.
 */
export interface ExpoGitPortDefaults {
  readonly loadLegacyFs: () => Promise<LegacyFileSystem>;
  readonly createHttp: () => HttpClient;
}

/**
 * @internal The built-in Expo default LegacyFS loader, loaded lazily.
 * Overridable through the @internal `defaults.loadLegacyFs` test seam.
 */
const defaultLegacyFsLoader = (): Promise<LegacyFileSystem> =>
  import('expo-file-system/legacy');

/**
 * Options carrying a **required** LegacyFS. This is the synchronous overload:
 * when `legacyFs` is supplied the factory builds paths/fs/http/port and returns
 * an `ExpoGitPort` directly through the same composition path.
 */
export type ExpoGitPortOptionsWithLegacyFs = ExpoGitPortOptions & {
  readonly legacyFs: LegacyFileSystem;
};

/** Options statically known to omit LegacyFS: the asynchronous overload. */
export type ExpoGitPortOptionsWithoutLegacyFs = ExpoGitPortOptions & {
  readonly legacyFs?: undefined;
};

/**
 * Internal composition seam: build the composed Expo Git port around an
 * already-constructed structural port. The public {@link createExpoGitPort}
 * supplies the real `git-isomorphic` implementation; tests supply a fake port
 * to verify delegation, reset ordering and worktree operations in isolation.
 * @internal
 */
export interface ComposeExpoGitPortOptions {
  readonly port: IsomorphicGitPort;
  readonly paths: ExpoPaths;
  readonly legacyFs: LegacyFileSystem;
}

class ComposedExpoGitPort extends GitPort implements ExpoGitPort {
  private readonly port: IsomorphicGitPort;
  private readonly paths: ExpoPaths;
  private readonly legacyFs: LegacyFileSystem;

  constructor(options: ComposeExpoGitPortOptions) {
    super();
    this.port = options.port;
    this.paths = options.paths;
    this.legacyFs = options.legacyFs;
  }

  /** Absolute path of a repo-relative worktree path. */
  private workPath(rel: string): string {
    return `${this.paths.workDir}/${rel}`;
  }

  // --- Delegated core primitives: results and errors pass through unchanged. ---

  override listServerRefs(
    url: string,
    creds: Credentials,
  ): Promise<ServerRef[]> {
    return this.port.listServerRefs(url, creds);
  }

  override initRepo(defaultBranch: string): Promise<void> {
    return this.port.initRepo(defaultBranch);
  }

  override addRemote(
    url: string,
    options?: RemoteCommandOptions,
  ): Promise<void> {
    return this.port.addRemote(url, options);
  }

  override fetch(
    ref: string,
    creds: Credentials,
    options?: FetchOptions,
  ): Promise<void> {
    return this.port.fetch(ref, creds, options);
  }

  override push(
    ref: string,
    creds: Credentials,
    options?: RemoteCommandOptions,
  ): Promise<void> {
    return this.port.push(ref, creds, options);
  }

  override listRefs(filepath: string): Promise<string[]> {
    return this.port.listRefs(filepath);
  }

  override resolveRef(ref: string): Promise<string> {
    return this.port.resolveRef(ref);
  }

  override resolveRefOrNull(ref: string): Promise<string | null> {
    return this.port.resolveRefOrNull(ref);
  }

  override writeRef(
    ref: string,
    value: string,
    options?: { readonly symbolic?: boolean; readonly force?: boolean },
  ): Promise<void> {
    return this.port.writeRef(ref, value, options);
  }

  override checkout(ref: string): Promise<void> {
    return this.port.checkout(ref);
  }

  override currentBranch(): Promise<string | null> {
    return this.port.currentBranch();
  }

  override findMergeBase(oids: readonly [string, string]): Promise<string[]> {
    return this.port.findMergeBase(oids);
  }

  override log(ref: string): Promise<Commit[]> {
    return this.port.log(ref);
  }

  override cherryPick(oid: string): Promise<void> {
    return this.port.cherryPick(oid);
  }

  override statusMatrix(): Promise<StatusRow[]> {
    return this.port.statusMatrix();
  }

  override addFile(filepath: string): Promise<void> {
    return this.port.addFile(filepath);
  }

  override removeFile(filepath: string): Promise<void> {
    return this.port.removeFile(filepath);
  }

  override commit(message: string, author: CommitAuthor): Promise<void> {
    return this.port.commit(message, author);
  }

  // --- Delegated generic worktree primitives (no `override`: interface-only). ---

  listWorkFiles(): Promise<string[]> {
    return this.port.listWorkFiles();
  }

  logPath(ref: string, pathPrefix: string): Promise<Commit[]> {
    return this.port.logPath(ref, pathPrefix);
  }

  // --- Expo sandbox and worktree operations. ---

  async resetSandbox(): Promise<void> {
    const { legacyFs, paths } = this;
    try {
      // Repository parent first, then idempotent deletion, then recreate both
      // empty directories in the current order (isomorphic-git stats '.' and
      // the gitdir before cloning, so both must exist).
      await ensureExpoDirectory(legacyFs, paths.toUri(paths.repoDir));
      await deleteExpoIdempotent(
        legacyFs,
        paths.toUri(paths.gitDir),
        paths.gitDir,
      );
      await deleteExpoIdempotent(
        legacyFs,
        paths.toUri(paths.workDir),
        paths.workDir,
      );
      await ensureExpoDirectory(legacyFs, paths.toUri(paths.gitDir));
      await ensureExpoDirectory(legacyFs, paths.toUri(paths.workDir));
    } catch (err) {
      throw toGitError(err);
    }
  }

  async readWorkFile(rel: string): Promise<string | null> {
    // The one explicitly nullable read: any failure (missing file, permission)
    // normalizes to null, preserving the characterized contract.
    try {
      return await this.legacyFs.readAsStringAsync(
        this.paths.toUri(this.workPath(rel)),
        { encoding: 'utf8' },
      );
    } catch {
      return null;
    }
  }

  writeWorkFile(rel: string, content: string): Promise<void> {
    // Direct UTF-8 overwrite: callers ensure the parent first (makeWorkDir).
    return this.legacyFs
      .writeAsStringAsync(this.paths.toUri(this.workPath(rel)), content, {
        encoding: 'utf8',
      })
      .catch((err) => {
        throw toGitError(err);
      });
  }

  makeWorkDir(rel: string): Promise<void> {
    return this.legacyFs
      .makeDirectoryAsync(this.paths.toUri(this.workPath(rel)), {
        intermediates: true,
      })
      .catch((err) => {
        throw toGitError(err);
      });
  }
}

/**
 * Compose the Expo Git port around an already-constructed structural port.
 * Internal seam used by the public factory and by focused delegation tests.
 * @internal
 */
export function composeExpoGitPort(
  options: ComposeExpoGitPortOptions,
): ExpoGitPort {
  return new ComposedExpoGitPort(options);
}

/**
 * Shared synchronous builder: create the composed Expo Git port for one
 * caller-supplied repository identity around an already-resolved LegacyFS.
 * Builds the pure paths, the injectable Expo filesystem, the traced HTTP client
 * and the `git-isomorphic` structural port with the same configuration, then
 * composes the sandbox/worktree operations around it. Both public overloads
 * funnel through this same composition path.
 */
function buildExpoGitPort(
  options: ExpoGitPortOptions,
  legacyFs: LegacyFileSystem,
): ExpoGitPort {
  const paths = createPaths(options);
  const namespace = options.namespace;
  const diagnostics = options.diagnostics;

  // `legacyFs` is supplied, so the /fs factory takes its synchronous overload.
  const fs = createExpoFsClient({
    paths,
    legacyFs,
    namespace,
    diagnostics,
  });
  const http =
    options.http ??
    options.defaults?.createHttp() ??
    createTracedHttp({ http: httpWeb, namespace, diagnostics });
  const port = createGitPort({
    fs,
    http,
    dir: paths.workDir,
    gitdir: paths.gitDir,
    remoteName: options.remoteName,
    namespace,
    diagnostics,
  });
  return composeExpoGitPort({ port, paths, legacyFs });
}

/**
 * Create the composed Expo Git port for one caller-supplied repository
 * identity.
 *
 * Overload contract:
 * - When `options.legacyFs` is supplied (required), paths/fs/http/port are
 *   built synchronously and an `ExpoGitPort` is returned directly — no
 *   Promise. This supports synchronous per-mount `useValue` composition in
 *   consumers that already hold a statically imported LegacyFS.
 * - When `legacyFs` is omitted, the built-in default LegacyFS loader
 *   (`defaultLegacyFsLoader`, still async and overridable through the
 *   @internal `defaults.loadLegacyFs` test seam) loads
 *   `expo-file-system/legacy` lazily on invocation and a `Promise<ExpoGitPort>`
 *   is returned.
 *
 * A wide-typed `ExpoGitPortOptions` variable returns the explicit union
 * `ExpoGitPort | Promise<ExpoGitPort>`, because its runtime contents determine
 * the branch. Use `ExpoGitPortOptionsWithLegacyFs` for a direct port or
 * `ExpoGitPortOptionsWithoutLegacyFs` for a Promise; `await` remains safe for
 * every form. No singleton is exported; composition and lifetime belong to the
 * caller.
 */
export function createExpoGitPort(
  options: ExpoGitPortOptionsWithLegacyFs,
): ExpoGitPort;
export function createExpoGitPort(
  options: ExpoGitPortOptionsWithoutLegacyFs,
): Promise<ExpoGitPort>;
export function createExpoGitPort(
  options: ExpoGitPortOptions,
): ExpoGitPort | Promise<ExpoGitPort>;
export function createExpoGitPort(
  options: ExpoGitPortOptions,
): ExpoGitPort | Promise<ExpoGitPort> {
  if (options.legacyFs) {
    return buildExpoGitPort(options, options.legacyFs);
  }
  const loadLegacyFs = options.defaults?.loadLegacyFs ?? defaultLegacyFsLoader;
  return loadLegacyFs().then((legacyFs) => buildExpoGitPort(options, legacyFs));
}
