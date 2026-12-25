import { describe, expect, it, vi } from 'vitest';
import type { BranchOptions } from './contracts';
import { GitError } from './errors';
import { pullRebase, syncRepository } from './sync';
import { FakeGitPort } from './testing/fake-git-port';

const CREDS = { username: 'camille-dev', password: 'tok' };

function makeSync(overrides: Record<string, unknown> = {}) {
  const git = new FakeGitPort();
  const diagnostics = { emit: vi.fn() };
  const mocks: Record<string, ReturnType<typeof vi.fn>> = {
    fetch: vi.fn().mockResolvedValue(undefined),
    resolveRef: vi.fn().mockResolvedValue('L'),
    resolveRefOrNull: vi.fn().mockResolvedValue('R'),
    writeRef: vi.fn().mockResolvedValue(undefined),
    checkout: vi.fn().mockResolvedValue(undefined),
    findMergeBase: vi.fn().mockResolvedValue(['R']),
    log: vi.fn().mockResolvedValue([]),
    cherryPick: vi.fn().mockResolvedValue(undefined),
    push: vi.fn().mockResolvedValue(undefined),
  };
  Object.assign(git, mocks, overrides);
  Object.assign(mocks, overrides);
  const options: BranchOptions = {
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'inku-kami',
    diagnostics,
  };
  return { git, options, mocks, diagnostics };
}

function upToDate(overrides: Record<string, unknown> = {}) {
  return makeSync({
    resolveRef: vi.fn().mockResolvedValue('X'),
    resolveRefOrNull: vi.fn().mockResolvedValue('X'),
    ...overrides,
  });
}

describe('sync workflows', () => {
  it('pulls rebase then pushes and reports the pull result', async () => {
    const { git, options, mocks } = upToDate();
    await expect(syncRepository(git, options)).resolves.toEqual({
      ok: true,
      result: 'up-to-date',
    });
    expect(mocks.fetch).toHaveBeenCalledWith('main', CREDS, {
      remoteName: 'origin',
    });
    expect(mocks.push).toHaveBeenCalledWith('main', CREDS, {
      remoteName: 'origin',
    });
    expect(mocks.fetch.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.push.mock.invocationCallOrder[0],
    );
    expect(mocks.writeRef).toHaveBeenCalledWith(
      'refs/remotes/origin/main',
      'X',
      { force: true },
    );
  });

  it('does not push when pull-rebase fails', async () => {
    const { git, options, mocks } = makeSync({
      fetch: vi.fn().mockRejectedValue(new GitError('auth', '401')),
    });
    await expect(syncRepository(git, options)).resolves.toEqual({
      ok: false,
      error: 'auth',
    });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('reports push failures as auth or network', async () => {
    const auth = upToDate({
      push: vi.fn().mockRejectedValue(new GitError('auth', '403')),
    });
    await expect(syncRepository(auth.git, auth.options)).resolves.toEqual({
      ok: false,
      error: 'auth',
    });
    const network = upToDate({
      push: vi.fn().mockRejectedValue(new GitError('network', 'boom')),
    });
    await expect(syncRepository(network.git, network.options)).resolves.toEqual(
      { ok: false, error: 'network' },
    );
  });

  it('does not automatically retry a rejected push', async () => {
    const { git, options, mocks } = upToDate({
      push: vi.fn().mockRejectedValue(new GitError('network', 'rejected')),
    });
    await expect(syncRepository(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('fast-forwards when the merge base is the local tip', async () => {
    const { git, options, mocks } = makeSync({
      resolveRef: vi.fn().mockResolvedValue('L'),
      resolveRefOrNull: vi.fn().mockResolvedValue('R'),
      findMergeBase: vi.fn().mockResolvedValue(['L']),
    });
    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: true,
      result: 'fast-forward',
    });
    expect(mocks.writeRef).toHaveBeenCalledWith('refs/heads/main', 'R', {
      force: true,
    });
    expect(mocks.checkout).toHaveBeenCalledWith('main');
    expect(mocks.cherryPick).not.toHaveBeenCalled();
  });

  it('is up-to-date when the merge base is the remote tip', async () => {
    const { git, options, mocks } = makeSync({
      resolveRef: vi.fn().mockResolvedValue('L'),
      resolveRefOrNull: vi.fn().mockResolvedValue('R'),
      findMergeBase: vi.fn().mockResolvedValue(['R']),
    });
    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: true,
      result: 'up-to-date',
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
  });

  it('falls back to FETCH_HEAD when the remote-tracking ref is missing', async () => {
    const { git, options, mocks } = makeSync({
      resolveRef: vi
        .fn()
        .mockImplementation((ref: string) =>
          Promise.resolve(ref === 'refs/heads/main' ? 'L' : 'R'),
        ),
      resolveRefOrNull: vi.fn().mockResolvedValue(null),
      findMergeBase: vi.fn().mockResolvedValue(['R']),
    });
    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: true,
      result: 'up-to-date',
    });
    expect(mocks.resolveRef).toHaveBeenCalledWith('FETCH_HEAD');
  });

  it('replays local-only commits on the remote tip oldest first', async () => {
    const { git, options, mocks } = makeSync({
      resolveRef: vi.fn().mockResolvedValue('L'),
      resolveRefOrNull: vi.fn().mockResolvedValue('R'),
      findMergeBase: vi.fn().mockResolvedValue(['B']),
      log: vi.fn().mockImplementation((ref: string) =>
        Promise.resolve(
          ref === 'R'
            ? [
                { oid: 'R', committedAt: 0, message: '' },
                { oid: 'B', committedAt: 0, message: '' },
              ]
            : [
                { oid: 'L1', committedAt: 0, message: '' },
                { oid: 'L2', committedAt: 0, message: '' },
                { oid: 'B', committedAt: 0, message: '' },
              ],
        ),
      ),
    });
    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: true,
      result: 'rebased',
    });
    expect(mocks.writeRef).toHaveBeenCalledWith('refs/heads/main', 'R', {
      force: true,
    });
    expect(mocks.writeRef.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.cherryPick.mock.invocationCallOrder[0],
    );
    expect(mocks.cherryPick.mock.calls).toEqual([['L2'], ['L1']]);
  });

  it('reports a cherry-pick conflict as conflict', async () => {
    const { git, options } = makeSync({
      resolveRef: vi.fn().mockResolvedValue('L'),
      resolveRefOrNull: vi.fn().mockResolvedValue('R'),
      findMergeBase: vi.fn().mockResolvedValue(['B']),
      log: vi
        .fn()
        .mockImplementation((ref: string) =>
          Promise.resolve(
            ref === 'R'
              ? [{ oid: 'R', committedAt: 0, message: '' }]
              : [{ oid: 'L1', committedAt: 0, message: '' }],
          ),
        ),
      cherryPick: vi
        .fn()
        .mockRejectedValue(
          new GitError(
            'conflict',
            'CONFLICT (content): automatic merge failed',
          ),
        ),
    });
    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
  });

  it('redacts a fake sync token from pushed errors and serialized diagnostics', async () => {
    const { git, options, diagnostics } = upToDate({
      push: vi
        .fn()
        .mockRejectedValue(new Error('push rejected FAKE_SYNC_TOKEN')),
    });
    const credentials = {
      username: 'camille-dev',
      password: 'FAKE_SYNC_TOKEN',
    };

    await expect(
      syncRepository(git, { ...options, credentials }),
    ).resolves.toEqual({ ok: false, error: 'network' });
    expect(JSON.stringify(diagnostics.emit.mock.calls)).not.toContain(
      'FAKE_SYNC_TOKEN',
    );
  });
});
