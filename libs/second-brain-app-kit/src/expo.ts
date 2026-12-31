import type { LegacyFileSystem } from '@anthonypena/git-expo/fs';
import {
  createExpoGitPort,
  type ExpoGitPortOptions,
} from '@anthonypena/git-expo/git';
import type { CanonicalConfig } from './config-codec';
import { GitCoreRepositoryHandle } from './git-core-repository-handle';
import {
  RepositoryRegistry,
  type BranchFor,
  type CredentialResolver,
} from './repository-registry';

export interface ExpoRepositoryRegistryOptions {
  readonly config: CanonicalConfig;
  readonly resolver: CredentialResolver;
  readonly remoteName: string;
  readonly branchFor: BranchFor;
  readonly namespace: string;
  readonly diagnostics?: ExpoGitPortOptions['diagnostics'];
  readonly documentDirectory: string | null | undefined;
  /** Return a distinct repository directory name for each repository id. */
  readonly repoDirNameFor: (repositoryId: string) => string;
  readonly gitDirName?: string;
  readonly workDirName?: string;
  readonly legacyFs?: LegacyFileSystem;
  readonly http?: ExpoGitPortOptions['http'];
}

/**
 * Create a registry whose repository handles lazily compose Expo Git ports.
 * The root entry never imports this module.
 */
export function createExpoRepositoryRegistry(
  options: ExpoRepositoryRegistryOptions,
): RepositoryRegistry<GitCoreRepositoryHandle> {
  return new RepositoryRegistry({
    config: options.config,
    resolver: options.resolver,
    remoteName: options.remoteName,
    branchFor: options.branchFor,
    factory: async ({ repository, remoteName }) => {
      const git = await createExpoGitPort({
        documentDirectory: options.documentDirectory,
        repoDirName: options.repoDirNameFor(repository.id),
        remoteName,
        namespace: options.namespace,
        diagnostics: options.diagnostics,
        gitDirName: options.gitDirName,
        workDirName: options.workDirName,
        legacyFs: options.legacyFs,
        http: options.http,
      });
      return new GitCoreRepositoryHandle({
        id: repository.id,
        git,
        namespace: options.namespace,
        diagnostics: options.diagnostics,
      });
    },
  });
}
