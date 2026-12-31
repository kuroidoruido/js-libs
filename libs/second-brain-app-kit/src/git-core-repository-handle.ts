import {
  syncRepository,
  type DiagnosticOptions,
  type GitPort,
  type SyncOutcome,
} from '@anthonypena/git-core';
import type {
  RepositoryHandle,
  RepositoryHandleSyncOptions,
} from './repository-registry';

export interface GitCoreRepositoryHandleOptions {
  readonly id: string;
  readonly git: GitPort | Promise<GitPort>;
  readonly namespace: string;
  readonly diagnostics?: DiagnosticOptions['diagnostics'];
}

/** Delegates synchronization to git-core without duplicating Git algorithms. */
export class GitCoreRepositoryHandle implements RepositoryHandle {
  readonly id: string;
  private readonly git: GitPort | Promise<GitPort>;
  private readonly namespace: string;
  private readonly diagnostics: DiagnosticOptions['diagnostics'];

  constructor(options: GitCoreRepositoryHandleOptions) {
    this.id = options.id;
    this.git = options.git;
    this.namespace = options.namespace;
    this.diagnostics = options.diagnostics;
  }

  async sync(options: RepositoryHandleSyncOptions): Promise<SyncOutcome> {
    const git = await this.git;
    return syncRepository(git, {
      branch: options.branch,
      remoteName: options.remoteName,
      credentials: options.credentials,
      namespace: this.namespace,
      diagnostics: this.diagnostics,
    });
  }
}
