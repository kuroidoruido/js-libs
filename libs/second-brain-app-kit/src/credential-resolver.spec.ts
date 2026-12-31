import type { Credentials } from '@anthonypena/git-core';
import { describe, expect, it, vi } from 'vitest';
import type { CanonicalConfig } from './config-codec';
import {
  CredentialResolver,
  RepositoryRegistry,
  type RegistryResult,
  type RepositoryFactoryContext,
  type RepositoryHandle,
} from './repository-registry';
import { multiRepositoryConfig } from './testing/canonical-fixtures';

type ResolverImplementation = (
  repositoryId: string,
  credentialId: string,
) => Promise<RegistryResult<Credentials>>;

class RecordingResolver extends CredentialResolver {
  readonly calls: Array<readonly [string, string]> = [];

  constructor(private readonly implementation: ResolverImplementation) {
    super();
  }

  resolve(
    repositoryId: string,
    credentialId: string,
  ): Promise<RegistryResult<Credentials>> {
    this.calls.push([repositoryId, credentialId]);
    return this.implementation(repositoryId, credentialId);
  }
}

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

function setup(
  implementation: ResolverImplementation = successfulResolution,
  config: CanonicalConfig = multiRepositoryConfig,
) {
  const resolver = new RecordingResolver(implementation);
  const factory = vi.fn<
    (context: RepositoryFactoryContext) => RepositoryHandle
  >(() => {
    throw new Error('Factory must not be called during credential resolution');
  });
  const registry = new RepositoryRegistry<RepositoryHandle>({
    config,
    factory,
    resolver,
    remoteName: 'upstream',
    branchFor: () => 'main',
  });
  return { factory, registry, resolver };
}

describe('credential resolver port', () => {
  it('passes only repository and credential ids and does not create handles', async () => {
    const { factory, registry, resolver } = setup();

    const resolved = await registry.resolveCredentials('personal');
    const missing = await registry.resolveCredentials('missing');

    expect(resolved).toEqual({
      ok: true,
      value: {
        username: 'user-personal',
        password: 'password-personal-pat',
      },
    });
    expect(resolver.calls).toEqual([['personal', 'personal-pat']]);
    expect(JSON.stringify(resolver.calls)).not.toContain('fake-personal-token');
    expect(missing).toMatchObject({
      ok: false,
      error: { kind: 'not-found', repositoryId: 'missing' },
    });
    expect(factory).not.toHaveBeenCalled();
  });

  it('never reads credential envelope payloads', async () => {
    const config = {
      ...multiRepositoryConfig,
      credentials: [
        {
          id: 'personal-pat',
          get data(): unknown {
            throw new Error('Envelope payload must not be read');
          },
        },
        multiRepositoryConfig.credentials[1],
      ],
    } satisfies CanonicalConfig;
    const { registry } = setup(successfulResolution, config);

    const resolved = await registry.resolveCredentials('personal');

    expect(resolved.ok).toBe(true);
  });

  it('isolates resolver failures and redacts error payloads', async () => {
    const { registry } = setup((repositoryId, credentialId) => {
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
      return Promise.resolve({
        ok: true,
        value: {
          username: 'shared-user',
          password: 'shared-password',
        },
      });
    });

    const [personal, shared] = await Promise.all([
      registry.resolveCredentials('personal'),
      registry.resolveCredentials('shared'),
    ]);

    expect(personal).toEqual({
      ok: false,
      error: {
        kind: 'credential',
        repositoryId: 'personal',
        credentialId: 'personal-pat',
        message: 'Credential resolution failed',
      },
    });
    expect(JSON.stringify(personal)).not.toContain('sensitive-resolver-detail');
    expect(JSON.stringify(personal)).not.toContain('fake-personal-token');
    expect(shared).toEqual({
      ok: true,
      value: { username: 'shared-user', password: 'shared-password' },
    });
  });

  it('rejects malformed resolver successes without exposing payloads', async () => {
    const { registry } = setup(() =>
      Promise.resolve({
        ok: true,
        value: {
          username: 'fake-user',
          password: 42,
          data: 'fake-personal-token',
        } as unknown as Credentials,
      }),
    );

    const resolved = await registry.resolveCredentials('personal');

    expect(resolved).toEqual({
      ok: false,
      error: {
        kind: 'credential',
        repositoryId: 'personal',
        credentialId: 'personal-pat',
        message: 'Credential resolution failed',
      },
    });
    expect(JSON.stringify(resolved)).not.toContain('fake-user');
    expect(JSON.stringify(resolved)).not.toContain('fake-personal-token');
    expect(JSON.stringify(resolved)).not.toContain('42');
  });

  it('maps thrown resolver errors to the same safe failure', async () => {
    const { registry } = setup(() =>
      Promise.reject(new Error('sensitive-throw fake-personal-token')),
    );

    const resolved = await registry.resolveCredentials('personal');

    expect(resolved).toEqual({
      ok: false,
      error: {
        kind: 'credential',
        repositoryId: 'personal',
        credentialId: 'personal-pat',
        message: 'Credential resolution failed',
      },
    });
    expect(JSON.stringify(resolved)).not.toContain('sensitive-throw');
    expect(JSON.stringify(resolved)).not.toContain('fake-personal-token');
  });
});
