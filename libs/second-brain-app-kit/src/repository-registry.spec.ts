import type { Credentials } from '@anthonypena/git-core';
import { describe, expect, it, vi } from 'vitest';
import { multiRepositoryConfig } from './testing/canonical-fixtures';
import {
  CredentialResolver,
  RepositoryRegistry,
  type RegistryResult,
  type RepositoryFactoryContext,
  type RepositoryHandle,
} from './repository-registry';

class FakeResolver extends CredentialResolver {
  resolve(
    repositoryId: string,
    credentialId: string,
  ): Promise<RegistryResult<Credentials>> {
    return Promise.resolve({
      ok: true,
      value: { username: repositoryId, password: credentialId },
    });
  }
}

function fakeHandle(id: string): RepositoryHandle {
  return {
    id,
    sync: vi.fn(async () => ({ ok: true, result: 'up-to-date' }) as const),
  };
}

function setup(
  implementation?: (
    context: RepositoryFactoryContext,
  ) => RepositoryHandle | Promise<RepositoryHandle>,
) {
  const factory = vi.fn(
    implementation ??
      ((context: RepositoryFactoryContext) =>
        fakeHandle(context.repository.id)),
  );
  const registry = new RepositoryRegistry({
    config: multiRepositoryConfig,
    factory,
    resolver: new FakeResolver(),
    remoteName: 'upstream',
    branchFor: () => 'main',
  });
  return { factory, registry };
}

describe('RepositoryRegistry lookups', () => {
  it('shares one repository handle between two paths of the same repository', async () => {
    const { factory, registry } = setup();

    const books = await registry.getProject('personal', 'books');
    const notes = await registry.getProject('personal', 'notes');

    expect(books.ok).toBe(true);
    expect(notes.ok).toBe(true);
    if (!books.ok || !notes.ok) {
      throw new Error('Expected successful project lookups');
    }
    expect(books.value.repository).toBe(notes.value.repository);
    expect(books.value.project.path).toBe('books');
    expect(notes.value.project.path).toBe('notes');
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith({
      repository: expect.objectContaining({ id: 'personal' }),
      remoteName: 'upstream',
    });
  });

  it('keeps different repository ids independent, including identical paths', async () => {
    const { factory, registry } = setup();

    const personal = await registry.getProject('personal', 'notes');
    const shared = await registry.getProject('shared', 'notes');

    expect(personal.ok).toBe(true);
    expect(shared.ok).toBe(true);
    if (!personal.ok || !shared.ok) {
      throw new Error('Expected successful project lookups');
    }
    expect(personal.value.repository).not.toBe(shared.value.repository);
    expect(personal.value.repository.id).toBe('personal');
    expect(shared.value.repository.id).toBe('shared');
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('returns not-found for unknown repositories and paths without creating handles', async () => {
    const { factory, registry } = setup();

    const unknownPath = await registry.getProject('personal', 'missing');
    const unknownProjectRepository = await registry.getProject(
      'missing',
      'books',
    );
    const unknownRepository = await registry.getRepository('missing');

    expect(unknownPath).toMatchObject({
      ok: false,
      error: { kind: 'not-found', repositoryId: 'personal' },
    });
    expect(unknownProjectRepository).toMatchObject({
      ok: false,
      error: { kind: 'not-found', repositoryId: 'missing' },
    });
    expect(unknownRepository).toMatchObject({
      ok: false,
      error: { kind: 'not-found', repositoryId: 'missing' },
    });
    expect(factory).not.toHaveBeenCalled();
  });

  it('mutualizes concurrent lookups of the same repository id', async () => {
    const { factory, registry } = setup(async (context) => {
      await Promise.resolve();
      return fakeHandle(context.repository.id);
    });

    const [first, second] = await Promise.all([
      registry.getRepository('personal'),
      registry.getRepository('personal'),
    ]);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      throw new Error('Expected successful repository lookups');
    }
    expect(first.value).toBe(second.value);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('uses safe factory errors and evicts failed creations for retry', async () => {
    let attempts = 0;
    const { factory, registry } = setup((context) => {
      attempts += 1;
      if (attempts === 1) {
        return Promise.reject(new Error('sensitive-factory-detail'));
      }
      return fakeHandle(context.repository.id);
    });

    const first = await registry.getRepository('personal');
    const second = await registry.getRepository('personal');

    expect(first).toMatchObject({
      ok: false,
      error: { kind: 'factory', repositoryId: 'personal' },
    });
    expect(JSON.stringify(first)).not.toContain('sensitive-factory-detail');
    expect(second.ok).toBe(true);
    expect(factory).toHaveBeenCalledTimes(2);
  });
});
