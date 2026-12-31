import type { Credentials, SyncOutcome } from '@anthonypena/git-core';
import type {
  CanonicalConfig,
  ProjectConfig,
  RepositoryConfig,
} from './config-codec';

export type RegistryErrorKind =
  | 'not-found'
  | 'factory'
  | 'credential'
  | 'branch'
  | 'sync';

/** Safe registry error: IDs and static messages only, never secret payloads. */
export interface RegistryError {
  readonly kind: RegistryErrorKind;
  readonly repositoryId: string;
  readonly credentialId?: string;
  readonly message: string;
}

export type RegistryResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RegistryError };

/** A registry/setup result wrapping the unchanged git-core workflow outcome. */
export type RepositorySyncResult = RegistryResult<SyncOutcome>;
export type RepositorySyncResults = Readonly<
  Record<string, RepositorySyncResult>
>;

export interface RepositoryHandleSyncOptions {
  readonly branch: string;
  readonly remoteName: string;
  readonly credentials: Credentials;
}

/** A repository instance created by the injected business-independent factory. */
export interface RepositoryHandle {
  readonly id: string;
  sync(options: RepositoryHandleSyncOptions): Promise<SyncOutcome>;
}

export interface RepositoryFactoryContext {
  readonly repository: RepositoryConfig;
  readonly remoteName: string;
}

export type RepositoryFactory<THandle extends RepositoryHandle> = (
  context: RepositoryFactoryContext,
) => THandle | Promise<THandle>;

export interface ProjectHandle<THandle extends RepositoryHandle> {
  readonly project: ProjectConfig;
  readonly repository: THandle;
}

/** Resolves opaque references without receiving credential envelope payloads. */
export abstract class CredentialResolver {
  abstract resolve(
    repositoryId: string,
    credentialId: string,
  ): Promise<RegistryResult<Credentials>>;
}

export type BranchFor = (repositoryId: string) => string | Promise<string>;

export interface RepositoryRegistryOptions<THandle extends RepositoryHandle> {
  readonly config: CanonicalConfig;
  readonly factory: RepositoryFactory<THandle>;
  readonly resolver: CredentialResolver;
  readonly remoteName: string;
  readonly branchFor: BranchFor;
}

function failure<T>(error: RegistryError): RegistryResult<T> {
  return { ok: false, error };
}

/**
 * Resolves configured repositories and projects. Project identity is the
 * composite (repository, path), and repository handles are cached by id.
 */
export class RepositoryRegistry<THandle extends RepositoryHandle> {
  private readonly config: CanonicalConfig;
  private readonly factory: RepositoryFactory<THandle>;
  private readonly resolver: CredentialResolver;
  private readonly remoteName: string;
  private readonly branchFor: BranchFor;
  private readonly handles = new Map<string, Promise<THandle>>();

  constructor(options: RepositoryRegistryOptions<THandle>) {
    this.config = options.config;
    this.factory = options.factory;
    this.resolver = options.resolver;
    this.remoteName = options.remoteName;
    this.branchFor = options.branchFor;
  }

  async getRepository(repositoryId: string): Promise<RegistryResult<THandle>> {
    const repository = this.config.repositories.find(
      (candidate) => candidate.id === repositoryId,
    );
    if (!repository) {
      return failure({
        kind: 'not-found',
        repositoryId,
        message: 'Repository not found',
      });
    }

    const cached = this.handles.get(repositoryId);
    if (cached) {
      return this.settleHandle(repositoryId, cached);
    }

    const pending = Promise.resolve().then(() =>
      this.factory({ repository, remoteName: this.remoteName }),
    );
    this.handles.set(repositoryId, pending);
    return this.settleHandle(repositoryId, pending);
  }

  async resolveCredentials(
    repositoryId: string,
  ): Promise<RegistryResult<Credentials>> {
    const repository = this.config.repositories.find(
      (candidate) => candidate.id === repositoryId,
    );
    if (!repository) {
      return failure({
        kind: 'not-found',
        repositoryId,
        message: 'Repository not found',
      });
    }

    const credentialId = repository.credential;
    try {
      const resolved = await this.resolver.resolve(repositoryId, credentialId);
      if (!resolved.ok) {
        return failure({
          kind: 'credential',
          repositoryId,
          credentialId,
          message: 'Credential resolution failed',
        });
      }
      const credentials = resolved.value as Partial<Credentials> | null;
      if (
        !credentials ||
        typeof credentials.username !== 'string' ||
        typeof credentials.password !== 'string'
      ) {
        return failure({
          kind: 'credential',
          repositoryId,
          credentialId,
          message: 'Credential resolution failed',
        });
      }
      return { ok: true, value: resolved.value };
    } catch {
      return failure({
        kind: 'credential',
        repositoryId,
        credentialId,
        message: 'Credential resolution failed',
      });
    }
  }

  async sync(repositoryId: string): Promise<RepositorySyncResult> {
    const repository = this.config.repositories.find(
      (candidate) => candidate.id === repositoryId,
    );
    if (!repository) {
      return failure({
        kind: 'not-found',
        repositoryId,
        message: 'Repository not found',
      });
    }

    let branch: string;
    try {
      branch = await this.branchFor(repositoryId);
    } catch {
      return failure({
        kind: 'branch',
        repositoryId,
        message: 'Branch resolution failed',
      });
    }

    const credentials = await this.resolveCredentials(repositoryId);
    if (!credentials.ok) {
      return failure(credentials.error);
    }

    const handle = await this.getRepository(repositoryId);
    if (!handle.ok) {
      return failure(handle.error);
    }

    try {
      const outcome = await handle.value.sync({
        branch,
        remoteName: this.remoteName,
        credentials: credentials.value,
      });
      return { ok: true, value: outcome };
    } catch {
      return failure({
        kind: 'sync',
        repositoryId,
        credentialId: repository.credential,
        message: 'Repository synchronization failed',
      });
    }
  }

  async syncAll(): Promise<RepositorySyncResults> {
    const entries = await Promise.all(
      this.config.repositories.map(async (repository) => {
        const result = await this.sync(repository.id);
        return [repository.id, result] as const;
      }),
    );
    return Object.fromEntries(entries);
  }

  async getProject(
    repositoryId: string,
    path: string,
  ): Promise<RegistryResult<ProjectHandle<THandle>>> {
    const project = this.config.projects.find(
      (candidate) =>
        candidate.repository === repositoryId && candidate.path === path,
    );
    if (!project) {
      const repositoryExists = this.config.repositories.some(
        (candidate) => candidate.id === repositoryId,
      );
      return failure({
        kind: 'not-found',
        repositoryId,
        message: repositoryExists
          ? 'Project not found'
          : 'Repository not found',
      });
    }

    const repository = await this.getRepository(repositoryId);
    if (!repository.ok) {
      return failure(repository.error);
    }
    return {
      ok: true,
      value: { project, repository: repository.value },
    };
  }

  private async settleHandle(
    repositoryId: string,
    pending: Promise<THandle>,
  ): Promise<RegistryResult<THandle>> {
    try {
      const handle = await pending;
      if (handle.id !== repositoryId) {
        if (this.handles.get(repositoryId) === pending) {
          this.handles.delete(repositoryId);
        }
        return failure({
          kind: 'factory',
          repositoryId,
          message: 'Repository factory returned a mismatched handle',
        });
      }
      return { ok: true, value: handle };
    } catch {
      if (this.handles.get(repositoryId) === pending) {
        this.handles.delete(repositoryId);
      }
      return failure({
        kind: 'factory',
        repositoryId,
        message: 'Repository factory failed',
      });
    }
  }
}
