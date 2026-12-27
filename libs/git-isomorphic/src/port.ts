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
   * Run one git operation: emit one sanitized failure diagnostic (credential
   * values are redacted through `secrets`) and convert any raw failure onto a
   * git-core `GitError` exactly once.
   */
  private async op<T>(
    scope: string,
    fn: () => Promise<T>,
    secrets: readonly string[] = [],
  ): Promise<T> {
    try {
      return await fn();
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
      () =>
        git.listServerRefs({
          http: this.http,
          url,
          onAuth: this.onAuth(creds),
          protocolVersion: 1,
        }),
      this.secretsOf(creds),
    );
  }

  override initRepo(defaultBranch: string): Promise<void> {
    return this.op('git.initRepo', () =>
      git.init({
        fs: this.fs,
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
    return this.op('git.addRemote', () =>
      git.addRemote({
        fs: this.fs,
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
      async () => {
        await git.fetch({
          fs: this.fs,
          http: this.http,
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
      async () => {
        await git.push({
          fs: this.fs,
          http: this.http,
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
    return this.op('git.listRefs', () =>
      git.listRefs({
        fs: this.fs,
        dir: this.dir,
        gitdir: this.gitdir,
        filepath,
      }),
    );
  }

  override resolveRef(ref: string): Promise<string> {
    return this.op('git.resolveRef', () =>
      git.resolveRef({
        fs: this.fs,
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
    return this.op('git.writeRef', () =>
      git.writeRef({
        fs: this.fs,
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
    return this.op('git.checkout', () =>
      git.checkout({
        fs: this.fs,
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
      (await this.op('git.currentBranch', () =>
        git.currentBranch({
          fs: this.fs,
          dir: this.dir,
          gitdir: this.gitdir,
          fullname: false,
        }),
      )) ?? null
    );
  }

  override findMergeBase(oids: readonly [string, string]): Promise<string[]> {
    return this.op('git.findMergeBase', () =>
      git.findMergeBase({
        fs: this.fs,
        dir: this.dir,
        gitdir: this.gitdir,
        oids: [...oids],
      }),
    );
  }

  override log(ref: string): Promise<Commit[]> {
    return this.op('git.log', async () => {
      const entries = await git.log({
        fs: this.fs,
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
    return this.op('git.logPath', async () => {
      const entries = await git.log({
        fs: this.fs,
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
    return this.op('git.cherryPick', async () => {
      await git.cherryPick({
        fs: this.fs,
        dir: this.dir,
        gitdir: this.gitdir,
        oid,
      });
    });
  }

  override statusMatrix(): Promise<StatusRow[]> {
    return this.op(
      'git.statusMatrix',
      () =>
        git.statusMatrix({
          fs: this.fs,
          dir: this.dir,
          gitdir: this.gitdir,
        }) as Promise<StatusRow[]>,
    );
  }

  override addFile(filepath: string): Promise<void> {
    return this.op('git.addFile', () =>
      git.add({
        fs: this.fs,
        dir: this.dir,
        gitdir: this.gitdir,
        filepath,
      }),
    );
  }

  override removeFile(filepath: string): Promise<void> {
    return this.op('git.removeFile', () =>
      git.remove({
        fs: this.fs,
        dir: this.dir,
        gitdir: this.gitdir,
        filepath,
      }),
    );
  }

  override commit(message: string, author: CommitAuthor): Promise<void> {
    return this.op('git.commit', async () => {
      await git.commit({
        fs: this.fs,
        dir: this.dir,
        gitdir: this.gitdir,
        message,
        author,
      });
    });
  }

  listWorkFiles(): Promise<string[]> {
    return this.op('git.listWorkFiles', () =>
      git.listFiles({
        fs: this.fs,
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
