import type {
  Credentials,
  FetchOptions,
  GitPort,
  RemoteCommandOptions,
} from '@anthonypena/git-core';
import type { LegacyFileSystem } from '@anthonypena/git-expo/fs';
import type { ExpoGitPortOptions } from '@anthonypena/git-expo/git';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createExpoGitPort: vi.fn(),
}));

vi.mock('@anthonypena/git-expo/git', () => ({
  createExpoGitPort: mocks.createExpoGitPort,
}));

import {
  createExpoRepositoryRegistry,
  type ExpoRepositoryRegistryOptions,
} from './expo';
import {
  CredentialResolver,
  type BranchFor,
  type RegistryResult,
} from './repository-registry';
import { multiRepositoryConfig } from './testing/canonical-fixtures';

class FakeResolver extends CredentialResolver {
  constructor(private readonly credentials: Credentials) {
    super();
  }

  resolve(): Promise<RegistryResult<Credentials>> {
    return Promise.resolve({ ok: true, value: this.credentials });
  }
}

function options(
  overrides: Partial<ExpoRepositoryRegistryOptions> = {},
): ExpoRepositoryRegistryOptions {
  return {
    config: multiRepositoryConfig,
    resolver: new FakeResolver({
      username: 'fake-user',
      password: 'fake-password',
    }),
    remoteName: 'upstream',
    branchFor: () => 'main',
    namespace: 'fake-app',
    documentDirectory: '/fake/documents',
    repoDirNameFor: (repositoryId) => `repo-${repositoryId}`,
    ...overrides,
  };
}

describe('Expo repository composition', () => {
  beforeEach(() => {
    mocks.createExpoGitPort.mockReset();
  });

  it('propagates filesystem options and operation context through git-core', async () => {
    const credentials: Credentials = {
      username: 'fake-user',
      password: 'fake-password',
    };
    const gitMocks = {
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
    mocks.createExpoGitPort.mockResolvedValue(gitMocks as unknown as GitPort);
    const legacyFs = {} as unknown as LegacyFileSystem;
    const http = {} as unknown as NonNullable<ExpoGitPortOptions['http']>;
    const repoDirNameFor = vi.fn(
      (repositoryId: string) => `repo-${repositoryId}`,
    );
    const branchFor: BranchFor = vi.fn(() => 'trunk');
    const diagnostics = { emit: vi.fn() };
    const registry = createExpoRepositoryRegistry(
      options({
        resolver: new FakeResolver(credentials),
        branchFor,
        diagnostics,
        repoDirNameFor,
        legacyFs,
        http,
        gitDirName: 'bare.git',
        workDirName: 'checkout',
      }),
    );

    const result = await registry.sync('personal');
    const cached = await registry.getRepository('personal');

    expect(result).toEqual({
      ok: true,
      value: { ok: true, result: 'up-to-date' },
    });
    expect(cached.ok).toBe(true);
    expect(repoDirNameFor).toHaveBeenCalledWith('personal');
    expect(branchFor).toHaveBeenCalledWith('personal');
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({ namespace: 'fake-app' }),
    );
    expect(mocks.createExpoGitPort).toHaveBeenCalledTimes(1);
    expect(mocks.createExpoGitPort).toHaveBeenCalledWith({
      documentDirectory: '/fake/documents',
      repoDirName: 'repo-personal',
      remoteName: 'upstream',
      namespace: 'fake-app',
      diagnostics,
      gitDirName: 'bare.git',
      workDirName: 'checkout',
      legacyFs,
      http,
    });
    expect(gitMocks.fetch).toHaveBeenCalledWith('trunk', credentials, {
      remoteName: 'upstream',
    });
    expect(gitMocks.fetch.mock.calls[0]?.[1]).toBe(credentials);
    expect(gitMocks.push).toHaveBeenCalledWith('trunk', credentials, {
      remoteName: 'upstream',
    });
  });

  it('composes independent ports for different repository ids', async () => {
    mocks.createExpoGitPort.mockImplementation(
      (composeOptions: { repoDirName: string }) =>
        Promise.resolve({
          repoDirName: composeOptions.repoDirName,
        } as unknown as GitPort),
    );
    const registry = createExpoRepositoryRegistry(options());

    const [personal, shared] = await Promise.all([
      registry.getRepository('personal'),
      registry.getRepository('shared'),
    ]);

    expect(personal.ok).toBe(true);
    expect(shared.ok).toBe(true);
    if (!personal.ok || !shared.ok) {
      throw new Error('Expected successful Expo composition');
    }
    expect(personal.value).not.toBe(shared.value);
    expect(personal.value.id).toBe('personal');
    expect(shared.value.id).toBe('shared');
    expect(mocks.createExpoGitPort).toHaveBeenCalledTimes(2);
    expect(mocks.createExpoGitPort).toHaveBeenCalledWith(
      expect.objectContaining({
        repoDirName: 'repo-personal',
        remoteName: 'upstream',
      }),
    );
    expect(mocks.createExpoGitPort).toHaveBeenCalledWith(
      expect.objectContaining({
        repoDirName: 'repo-shared',
        remoteName: 'upstream',
      }),
    );
  });

  it('maps composition failures safely and retries after cache eviction', async () => {
    mocks.createExpoGitPort
      .mockRejectedValueOnce(new Error('sensitive-expo-detail'))
      .mockResolvedValueOnce({} as unknown as GitPort);
    const registry = createExpoRepositoryRegistry(options());

    const first = await registry.getRepository('personal');
    const second = await registry.getRepository('personal');

    expect(first).toMatchObject({
      ok: false,
      error: { kind: 'factory', repositoryId: 'personal' },
    });
    expect(JSON.stringify(first)).not.toContain('sensitive-expo-detail');
    expect(second.ok).toBe(true);
    expect(mocks.createExpoGitPort).toHaveBeenCalledTimes(2);
  });
});
