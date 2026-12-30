import { describe, expect, it, vi } from 'vitest';
import { GitPort, type BranchOptions } from './contracts';
import { expandDiagnosticSecrets } from './diagnostic-secrets';
import { GitError } from './errors';
import { pullRebase, push, syncRepository } from './sync';
import { FakeGitPort } from './testing/fake-git-port';

const CREDS = { username: 'camille-dev', password: 'tok' };

/** Structural fixture mirroring the transport PushRejectedError payload shape. */
function pushRejectedFixture(reason: string) {
  const error = new Error(
    reason === 'not-fast-forward'
      ? 'Push rejected because it was not a simple fast-forward. Use "force: true" to override.'
      : 'Push rejected because tag already exists. Use "force: true" to override.',
  );
  error.name = 'PushRejectedError';
  return Object.assign(error, {
    code: 'PushRejectedError',
    data: { reason },
  });
}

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

describe('push', () => {
  it('pushes and updates the remote-tracking ref after success', async () => {
    const { git, options, mocks } = makeSync();
    await expect(push(git, options)).resolves.toEqual({ ok: true });
    expect(mocks.push).toHaveBeenCalledWith('main', CREDS, {
      remoteName: 'origin',
    });
    expect(mocks.writeRef).toHaveBeenCalledWith(
      'refs/remotes/origin/main',
      'L',
      { force: true },
    );
  });

  it('maps a remote-advance rejection to conflict without updating the remote-tracking ref', async () => {
    const { git, options, mocks } = makeSync({
      push: vi.fn().mockRejectedValue(pushRejectedFixture('not-fast-forward')),
    });
    await expect(push(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
  });

  it('maps a wrapped remote-advance rejection to conflict', async () => {
    const { git, options } = makeSync({
      push: vi.fn().mockRejectedValue(
        new GitError('network', 'push failed', {
          cause: pushRejectedFixture('not-fast-forward'),
        }),
      ),
    });
    await expect(push(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
  });

  it('maps authentication failures to auth', async () => {
    const { git, options, mocks } = makeSync({
      push: vi.fn().mockRejectedValue(new GitError('auth', '403')),
    });
    await expect(push(git, options)).resolves.toEqual({
      ok: false,
      error: 'auth',
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
  });

  it('maps ordinary network failures to network', async () => {
    const gitError = makeSync({
      push: vi.fn().mockRejectedValue(new GitError('network', 'boom')),
    });
    await expect(push(gitError.git, gitError.options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    const offline = makeSync({
      push: vi.fn().mockRejectedValue(new Error('offline')),
    });
    await expect(push(offline.git, offline.options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    const tagExists = makeSync({
      push: vi.fn().mockRejectedValue(pushRejectedFixture('tag-exists')),
    });
    await expect(push(tagExists.git, tagExists.options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
  });

  it('redacts a fake push token from serialized diagnostics', async () => {
    const token = 'FAKE_PUSH_TOKEN';
    const { git, options, diagnostics } = makeSync({
      push: vi.fn().mockRejectedValue(new Error(`push failed ${token}`)),
    });
    await expect(
      push(git, {
        ...options,
        credentials: { username: 'camille-dev', password: token },
      }),
    ).resolves.toEqual({ ok: false, error: 'network' });
    expect(JSON.stringify(diagnostics.emit.mock.calls)).not.toContain(token);
  });
});

describe('credential diagnostics', () => {
  it('redacts both fields and expanded forms in direct pull-rebase and push', async () => {
    const credentials = {
      username: 'sync-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const pull = makeSync({
      fetch: vi
        .fn()
        .mockRejectedValue(new GitError('network', forms.join('|'))),
    });
    const pushSetup = makeSync({
      push: vi.fn().mockRejectedValue(new GitError('auth', forms.join('|'))),
    });

    await expect(
      pullRebase(pull.git, { ...pull.options, credentials }),
    ).resolves.toEqual({ ok: false, error: 'network' });
    await expect(
      push(pushSetup.git, { ...pushSetup.options, credentials }),
    ).resolves.toEqual({ ok: false, error: 'auth' });
    expect(pull.mocks.fetch).toHaveBeenCalledWith('main', credentials, {
      remoteName: 'origin',
    });
    expect(pushSetup.mocks.push).toHaveBeenCalledWith('main', credentials, {
      remoteName: 'origin',
    });

    for (const setup of [pull, pushSetup]) {
      const serialized = JSON.stringify(setup.diagnostics.emit.mock.calls);
      for (const form of forms) expect(serialized).not.toContain(form);
    }
  });
});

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
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('reports push failures as auth or network without a retry', async () => {
    const auth = upToDate({
      push: vi.fn().mockRejectedValue(new GitError('auth', '403')),
    });
    await expect(syncRepository(auth.git, auth.options)).resolves.toEqual({
      ok: false,
      error: 'auth',
    });
    expect(auth.mocks.push).toHaveBeenCalledTimes(1);
    expect(auth.mocks.fetch).toHaveBeenCalledTimes(1);
    const network = upToDate({
      push: vi.fn().mockRejectedValue(new GitError('network', 'boom')),
    });
    await expect(syncRepository(network.git, network.options)).resolves.toEqual(
      { ok: false, error: 'network' },
    );
    expect(network.mocks.push).toHaveBeenCalledTimes(1);
    expect(network.mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not automatically retry an ordinary network push failure', async () => {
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

  it('retries exactly once after a remote-advance rejection and returns the latest pull result', async () => {
    const { git, options, mocks } = makeSync({
      resolveRef: vi
        .fn()
        .mockResolvedValueOnce('X')
        .mockResolvedValueOnce('L')
        .mockResolvedValue('L'),
      resolveRefOrNull: vi
        .fn()
        .mockResolvedValueOnce('X')
        .mockResolvedValue('R'),
      findMergeBase: vi.fn().mockResolvedValue(['L']),
      push: vi
        .fn()
        .mockRejectedValueOnce(pushRejectedFixture('not-fast-forward'))
        .mockResolvedValue(undefined),
    });
    await expect(syncRepository(git, options)).resolves.toEqual({
      ok: true,
      result: 'fast-forward',
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(2);
    expect(mocks.findMergeBase).toHaveBeenCalledTimes(1);
    expect(mocks.push.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.fetch.mock.invocationCallOrder[1],
    );
    expect(mocks.writeRef).toHaveBeenCalledWith(
      'refs/remotes/origin/main',
      'L',
      { force: true },
    );
  });

  it('redacts both credential fields during a conflict retry without changing retry behavior', async () => {
    const credentials = {
      username: 'retry-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const rejection = pushRejectedFixture('not-fast-forward');
    rejection.message += ` ${forms.join('|')}`;
    const { git, options, mocks, diagnostics } = upToDate({
      push: vi
        .fn()
        .mockRejectedValueOnce(rejection)
        .mockResolvedValue(undefined),
    });

    await expect(
      syncRepository(git, { ...options, credentials }),
    ).resolves.toEqual({ ok: true, result: 'up-to-date' });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenNthCalledWith(1, 'main', credentials, {
      remoteName: 'origin',
    });
    expect(mocks.push).toHaveBeenNthCalledWith(2, 'main', credentials, {
      remoteName: 'origin',
    });

    const serialized = JSON.stringify(diagnostics.emit.mock.calls);
    for (const form of forms) expect(serialized).not.toContain(form);
  });

  it('returns a retry pull conflict without attempting the second push', async () => {
    const { git, options, mocks } = makeSync({
      fetch: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(
          new GitError(
            'conflict',
            'CONFLICT (content): automatic merge failed',
          ),
        ),
      push: vi
        .fn()
        .mockRejectedValueOnce(pushRejectedFixture('not-fast-forward')),
    });
    await expect(syncRepository(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('returns conflict after a double remote-advance rejection without further attempts', async () => {
    const { git, options, mocks } = makeSync({
      push: vi.fn().mockRejectedValue(pushRejectedFixture('not-fast-forward')),
    });
    await expect(syncRepository(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(2);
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

  it('runs the README sync retry example', async () => {
    const port = Object.create(GitPort.prototype) as GitPort;
    let pushes = 0;
    Object.assign(port, {
      fetch: async () => {},
      resolveRef: async () => 'abc',
      resolveRefOrNull: async () => 'abc',
      writeRef: async () => {},
      push: async () => {
        pushes += 1;
        if (pushes === 1) throw new Error('push rejected: non-fast-forward');
      },
    });

    const outcome = await syncRepository(port, {
      branch: 'main',
      credentials: { username: 'fixture', password: 'FAKE_TOKEN_NOT_A_SECRET' },
      remoteName: 'origin',
      namespace: 'docs',
    });
    expect(outcome).toEqual({ ok: true, result: 'up-to-date' });
    expect(pushes).toBe(2);
  });
});
