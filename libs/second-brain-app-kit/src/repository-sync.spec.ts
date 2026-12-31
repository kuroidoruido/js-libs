import type {
  Credentials,
  FetchOptions,
  GitPort,
  RemoteCommandOptions,
} from '@anthonypena/git-core';
import { describe, expect, it, vi } from 'vitest';
import { GitCoreRepositoryHandle } from './git-core-repository-handle';
import {
  CredentialResolver,
  RepositoryRegistry,
  type BranchFor,
  type RegistryResult,
  type RepositoryFactoryContext,
  type RepositoryHandle,
} from './repository-registry';
import { multiRepositoryConfig } from './testing/canonical-fixtures';

type ResolverImplementation = (
  repositoryId: string,
  credentialId: string,
) => Promise<RegistryResult<Credentials>>;

const successfulResolution: ResolverImplementation = (
  repositoryId,
  credentialId,
) =>
  Promise.resolve({
    ok: true,
    value: {
      username: `user-${repositoryId}`,
      password: `password-${credentialId}`,
    },
  });

class FakeResolver extends CredentialResolver {
  constructor(
    private readonly implementation: ResolverImplementation = successfulResolution,
  ) {
    super();
  }

  resolve(
    repositoryId: string,
    credentialId: string,
  ): Promise<RegistryResult<Credentials>> {
    return this.implementation(repositoryId, credentialId);
  }
}

function setupSync(options: {
  readonly handles: Record<string, RepositoryHandle>;
  readonly resolver?: CredentialResolver;
  readonly branchFor?: BranchFor;
}) {
  const factory = vi.fn(
    (context: RepositoryFactoryContext): RepositoryHandle => {
      const handle = options.handles[context.repository.id];
      if (!handle) {
        throw new Error('Missing fake repository handle');
      }
      return handle;
    },
  );
  const registry = new RepositoryRegistry({
    config: multiRepositoryConfig,
    factory,
    resolver: options.resolver ?? new FakeResolver(),
    remoteName: 'upstream',
    branchFor: options.branchFor ?? (() => 'main'),
  });
  return { factory, registry };
}

describe('repository synchronization', () => {
  it('delegates to git-core with custom branch, remote and the same credentials object', async () => {
    const credentials: Credentials = {
      username: 'fake-user',
      password: 'fake-password',
    };
    const mocks = {
      fetch: vi
        .fn<
          (
            ref: string,
            creds: Credentials,
            options?: FetchOptions,
          ) => Promise<void>
        >()
        .mockResolvedValue(undefined),
      resolveRef: vi
        .fn<(ref: string) => Promise<string>>()
        .mockResolvedValue('same-oid'),
      resolveRefOrNull: vi
        .fn<(ref: string) => Promise<string | null>>()
        .mockResolvedValue('same-oid'),
      push: vi
        .fn<
          (
            ref: string,
            creds: Credentials,
            options?: RemoteCommandOptions,
          ) => Promise<void>
        >()
        .mockResolvedValue(undefined),
      writeRef: vi
        .fn<
          (
            ref: string,
            value: string,
            options?: { readonly symbolic?: boolean; readonly force?: boolean },
          ) => Promise<void>
        >()
        .mockResolvedValue(undefined),
    };
    const diagnostics = { emit: vi.fn() };
    const handle = new GitCoreRepositoryHandle({
      id: 'personal',
      git: Promise.resolve(mocks as unknown as GitPort),
      namespace: 'fake-app',
      diagnostics,
    });
    const branchFor = vi.fn((repositoryId: string) =>
      repositoryId === 'personal' ? 'trunk' : 'main',
    );
    const { registry } = setupSync({
      handles: { personal: handle },
      resolver: new FakeResolver(() =>
        Promise.resolve({ ok: true, value: credentials }),
      ),
      branchFor,
    });

    const result = await registry.sync('personal');

    expect(result).toEqual({
      ok: true,
      value: { ok: true, result: 'up-to-date' },
    });
    expect(branchFor).toHaveBeenCalledWith('personal');
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        namespace: 'fake-app',
        scope: 'git.pullRebase',
      }),
    );
    expect(mocks.fetch).toHaveBeenCalledWith('trunk', credentials, {
      remoteName: 'upstream',
    });
    expect(mocks.fetch.mock.calls[0]?.[1]).toBe(credentials);
    expect(mocks.resolveRefOrNull).toHaveBeenCalledWith(
      'refs/remotes/upstream/trunk',
    );
    expect(mocks.push).toHaveBeenCalledWith('trunk', credentials, {
      remoteName: 'upstream',
    });
    expect(mocks.push.mock.calls[0]?.[1]).toBe(credentials);
    expect(mocks.writeRef).toHaveBeenCalledWith(
      'refs/remotes/upstream/trunk',
      'same-oid',
      { force: true },
    );
  });

  it('collects sync-all outcomes when one repository returns a conflict', async () => {
    const personalSync = vi.fn<RepositoryHandle['sync']>().mockResolvedValue({
      ok: false,
      error: 'conflict',
    });
    const sharedSync = vi
      .fn<RepositoryHandle['sync']>()
      .mockImplementation(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        return { ok: true, result: 'fast-forward' };
      });
    const { registry } = setupSync({
      handles: {
        personal: { id: 'personal', sync: personalSync },
        shared: { id: 'shared', sync: sharedSync },
      },
    });

    const results = await registry.syncAll();

    expect(results).toEqual({
      personal: { ok: true, value: { ok: false, error: 'conflict' } },
      shared: { ok: true, value: { ok: true, result: 'fast-forward' } },
    });
    expect(personalSync).toHaveBeenCalledTimes(1);
    expect(sharedSync).toHaveBeenCalledTimes(1);
  });

  it('keeps resolver failure at its repository boundary during sync-all', async () => {
    const personalSync = vi.fn<RepositoryHandle['sync']>().mockResolvedValue({
      ok: true,
      result: 'up-to-date',
    });
    const sharedSync = vi.fn<RepositoryHandle['sync']>().mockResolvedValue({
      ok: true,
      result: 'up-to-date',
    });
    const resolver = new FakeResolver((repositoryId, credentialId) => {
      if (repositoryId === 'personal') {
        return Promise.resolve({
          ok: false,
          error: {
            kind: 'credential',
            repositoryId,
            credentialId,
            message: 'sensitive-resolver-detail fake-personal-token',
          },
        });
      }
      return successfulResolution(repositoryId, credentialId);
    });
    const { factory, registry } = setupSync({
      handles: {
        personal: { id: 'personal', sync: personalSync },
        shared: { id: 'shared', sync: sharedSync },
      },
      resolver,
    });

    const results = await registry.syncAll();

    expect(results.personal).toEqual({
      ok: false,
      error: {
        kind: 'credential',
        repositoryId: 'personal',
        credentialId: 'personal-pat',
        message: 'Credential resolution failed',
      },
    });
    expect(JSON.stringify(results.personal)).not.toContain(
      'sensitive-resolver-detail',
    );
    expect(results.shared).toEqual({
      ok: true,
      value: { ok: true, result: 'up-to-date' },
    });
    expect(personalSync).not.toHaveBeenCalled();
    expect(sharedSync).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith({
      repository: expect.objectContaining({ id: 'shared' }),
      remoteName: 'upstream',
    });
  });

  it('redacts branch failures and keeps them at the repository boundary', async () => {
    const personalSync = vi.fn<RepositoryHandle['sync']>().mockResolvedValue({
      ok: true,
      result: 'up-to-date',
    });
    const sharedSync = vi.fn<RepositoryHandle['sync']>().mockResolvedValue({
      ok: true,
      result: 'up-to-date',
    });
    const resolveCredentials = vi.fn(successfulResolution);
    const branchFor = vi.fn((repositoryId: string) => {
      if (repositoryId === 'personal') {
        throw new Error('sensitive-branch-detail fake-personal-token');
      }
      return 'main';
    });
    const { factory, registry } = setupSync({
      handles: {
        personal: { id: 'personal', sync: personalSync },
        shared: { id: 'shared', sync: sharedSync },
      },
      resolver: new FakeResolver(resolveCredentials),
      branchFor,
    });

    const results = await registry.syncAll();

    expect(results.personal).toEqual({
      ok: false,
      error: {
        kind: 'branch',
        repositoryId: 'personal',
        message: 'Branch resolution failed',
      },
    });
    expect(JSON.stringify(results.personal)).not.toContain(
      'sensitive-branch-detail',
    );
    expect(JSON.stringify(results.personal)).not.toContain(
      'fake-personal-token',
    );
    expect(results.shared).toEqual({
      ok: true,
      value: { ok: true, result: 'up-to-date' },
    });
    expect(resolveCredentials).toHaveBeenCalledTimes(1);
    expect(resolveCredentials).toHaveBeenCalledWith('shared', 'shared-pat');
    expect(personalSync).not.toHaveBeenCalled();
    expect(sharedSync).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith({
      repository: expect.objectContaining({ id: 'shared' }),
      remoteName: 'upstream',
    });
  });

  it('redacts thrown sync errors without cancelling another repository', async () => {
    const personalSync = vi
      .fn<RepositoryHandle['sync']>()
      .mockRejectedValue(
        new Error('sensitive-sync-detail fake-personal-token'),
      );
    const sharedSync = vi.fn<RepositoryHandle['sync']>().mockResolvedValue({
      ok: true,
      result: 'up-to-date',
    });
    const { registry } = setupSync({
      handles: {
        personal: { id: 'personal', sync: personalSync },
        shared: { id: 'shared', sync: sharedSync },
      },
    });

    const results = await registry.syncAll();

    expect(results.personal).toEqual({
      ok: false,
      error: {
        kind: 'sync',
        repositoryId: 'personal',
        credentialId: 'personal-pat',
        message: 'Repository synchronization failed',
      },
    });
    expect(JSON.stringify(results.personal)).not.toContain(
      'sensitive-sync-detail',
    );
    expect(JSON.stringify(results.personal)).not.toContain(
      'fake-personal-token',
    );
    expect(results.shared).toEqual({
      ok: true,
      value: { ok: true, result: 'up-to-date' },
    });
    expect(sharedSync).toHaveBeenCalledTimes(1);
  });
});
