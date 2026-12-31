import type { DiagnosticOptions } from './diagnostics';

export interface Credentials {
  readonly username: string;
  readonly password: string;
}

export interface ServerRef {
  readonly ref: string;
  readonly oid: string;
}

export interface Commit {
  readonly oid: string;
  readonly committedAt: number;
  readonly message: string;
}

export type StatusRow = readonly [
  filepath: string,
  head: 0 | 1,
  workdir: 0 | 1 | 2,
  stage: 0 | 1 | 2 | 3,
];

export interface CommitAuthor {
  readonly name: string;
  readonly email: string;
}

export interface RemoteCommandOptions {
  readonly remoteName?: string;
}

export interface FetchOptions extends RemoteCommandOptions {
  readonly tags?: boolean;
}

/** Primitives required by the framework-independent workflows. */
export abstract class GitPort {
  abstract listServerRefs(
    url: string,
    creds: Credentials,
  ): Promise<ServerRef[]>;
  abstract initRepo(defaultBranch: string): Promise<void>;
  abstract addRemote(
    url: string,
    options?: RemoteCommandOptions,
  ): Promise<void>;
  abstract fetch(
    ref: string,
    creds: Credentials,
    options?: FetchOptions,
  ): Promise<void>;
  abstract push(
    ref: string,
    creds: Credentials,
    options?: RemoteCommandOptions,
  ): Promise<void>;
  abstract listRefs(filepath: string): Promise<string[]>;
  abstract resolveRef(ref: string): Promise<string>;
  abstract resolveRefOrNull(ref: string): Promise<string | null>;
  abstract writeRef(
    ref: string,
    value: string,
    options?: { readonly symbolic?: boolean; readonly force?: boolean },
  ): Promise<void>;
  /** Check out a branch or commit OID; commit OIDs detach HEAD for divergent replay. */
  abstract checkout(ref: string): Promise<void>;
  abstract currentBranch(): Promise<string | null>;
  abstract findMergeBase(oids: readonly [string, string]): Promise<string[]>;
  /** Newest-first order is required by `src/sync.ts`; pull-rebase reverses local-only commits for oldest-first replay. */
  abstract log(ref: string): Promise<Commit[]>;
  /** Replay one commit onto current HEAD, including the detached HEAD used by pull-rebase. */
  abstract cherryPick(oid: string): Promise<void>;
  abstract statusMatrix(): Promise<StatusRow[]>;
  abstract addFile(filepath: string): Promise<void>;
  abstract removeFile(filepath: string): Promise<void>;
  abstract commit(message: string, author: CommitAuthor): Promise<void>;
}

export interface RepositoryOptions extends DiagnosticOptions {
  readonly remoteName: string;
}

export interface CloneOptions extends RepositoryOptions {
  readonly remoteUrl: string;
  readonly credentials: Credentials;
  readonly resetRepository: () => Promise<void>;
}

export interface BranchOptions extends RepositoryOptions {
  readonly branch: string;
  readonly credentials: Credentials;
}

export interface CommitOptions extends DiagnosticOptions {
  readonly rootPath: string;
  readonly message: string;
  readonly author: CommitAuthor;
}

export interface CommitAndSyncOptions extends BranchOptions {
  readonly rootPath: string;
  readonly message: string;
  readonly author: CommitAuthor;
}
