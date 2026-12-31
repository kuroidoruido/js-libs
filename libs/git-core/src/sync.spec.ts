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

interface DivergentReplayState {
  branchOid: string;
  headOid: string;
  attached: boolean;
}

interface DivergentReplayHooks {
  readonly replay?: (
    oid: string,
    state: DivergentReplayState,
  ) => void | Promise<void>;
  readonly checkout?: (
    ref: string,
    state: DivergentReplayState,
  ) => void | Promise<void>;
  readonly writeRef?: (
    value: string,
    state: DivergentReplayState,
  ) => void | Promise<void>;
}

function makeDivergentReplay(hooks: DivergentReplayHooks = {}) {
  const state: DivergentReplayState = {
    branchOid: 'L1',
    headOid: 'L1',
    attached: true,
  };
  const history = (oids: readonly string[]) =>
    oids.map((oid) => ({ oid, committedAt: 0, message: oid }));
  const setup = makeSync({
    resolveRef: vi.fn().mockImplementation((ref: string) => {
      if (ref === 'refs/heads/main') return Promise.resolve(state.branchOid);
      if (ref === 'HEAD') return Promise.resolve(state.headOid);
      return Promise.resolve('R');
    }),
    resolveRefOrNull: vi.fn().mockResolvedValue('R'),
    findMergeBase: vi.fn().mockResolvedValue(['B']),
    log: vi
      .fn()
      .mockImplementation((ref: string) =>
        Promise.resolve(
          ref === 'R' ? history(['R', 'B']) : history(['L1', 'L2', 'B']),
        ),
      ),
    checkout: vi.fn().mockImplementation(async (ref: string) => {
      await hooks.checkout?.(ref, state);
      if (ref === 'main') {
        state.headOid = state.branchOid;
        state.attached = true;
      } else {
        state.headOid = ref;
        state.attached = false;
      }
    }),
    writeRef: vi.fn().mockImplementation(async (ref: string, value: string) => {
      if (ref === 'refs/heads/main') {
        await hooks.writeRef?.(value, state);
        state.branchOid = value;
      }
    }),
    cherryPick: vi.fn().mockImplementation(async (oid: string) => {
      if (hooks.replay) {
        await hooks.replay(oid, state);
        return;
      }
      state.headOid = `RP-${oid}`;
    }),
  });
  return { ...setup, state };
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

  it('replays on detached HEAD oldest first before finalizing the branch', async () => {
    const branchTipsAtWrite: string[] = [];
    const { git, options, mocks, state } = makeDivergentReplay({
      writeRef: (_value, current) => {
        branchTipsAtWrite.push(current.branchOid);
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: true,
      result: 'rebased',
    });
    expect(mocks.cherryPick.mock.calls).toEqual([['L2'], ['L1']]);
    expect(branchTipsAtWrite).toEqual(['L1']);
    expect(mocks.checkout.mock.calls).toEqual([['R'], ['main']]);
    expect(mocks.writeRef).toHaveBeenCalledTimes(1);
    expect(mocks.writeRef).toHaveBeenCalledWith('refs/heads/main', 'RP-L1', {
      force: true,
    });
    expect(state).toEqual({
      branchOid: 'RP-L1',
      headOid: 'RP-L1',
      attached: true,
    });
  });

  it('restores the pre-pull tip when the first replayed commit fails', async () => {
    const { git, options, mocks, state } = makeDivergentReplay({
      replay: () => {
        throw new GitError(
          'conflict',
          'CONFLICT (content): automatic merge failed',
        );
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
    expect(state).toEqual({
      branchOid: 'L1',
      headOid: 'L1',
      attached: true,
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
    expect(mocks.checkout.mock.calls).toEqual([['R'], ['main']]);
  });

  it('rolls back a partial replay when a later commit fails', async () => {
    const { git, options, mocks, state } = makeDivergentReplay({
      replay: (oid, current) => {
        if (oid === 'L2') {
          current.headOid = 'RP2';
          return;
        }
        throw new GitError('conflict', 'later replay conflict');
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
    expect(mocks.cherryPick.mock.calls).toEqual([['L2'], ['L1']]);
    expect(state).toEqual({
      branchOid: 'L1',
      headOid: 'L1',
      attached: true,
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
    expect(mocks.checkout.mock.calls).toEqual([['R'], ['main']]);
  });

  it('restores the local branch when the initial detached checkout fails', async () => {
    const { git, options, mocks, state } = makeDivergentReplay({
      checkout: (ref, current) => {
        if (ref === 'R') {
          current.headOid = 'R';
          current.attached = false;
          throw new GitError('network', 'initial checkout failed');
        }
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    expect(state).toEqual({
      branchOid: 'L1',
      headOid: 'L1',
      attached: true,
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
    expect(mocks.checkout.mock.calls).toEqual([['R'], ['main']]);
  });

  it('restores the local branch when a pick advances HEAD before throwing', async () => {
    const { git, options, mocks, state } = makeDivergentReplay({
      replay: (_oid, current) => {
        current.headOid = 'BROKEN-HEAD';
        throw new GitError('network', 'worktree write failed after HEAD moved');
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    expect(state).toEqual({
      branchOid: 'L1',
      headOid: 'L1',
      attached: true,
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
    expect(mocks.checkout.mock.calls).toEqual([['R'], ['main']]);
  });

  it('restores localOid when the final ref write fails after moving the branch', async () => {
    const { git, options, mocks, state } = makeDivergentReplay({
      writeRef: (value, current) => {
        if (value === 'RP-L1') {
          current.branchOid = value;
          throw new GitError('network', 'final ref write failed');
        }
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    expect(state).toEqual({
      branchOid: 'L1',
      headOid: 'L1',
      attached: true,
    });
    expect(mocks.writeRef.mock.calls).toEqual([
      ['refs/heads/main', 'RP-L1', { force: true }],
      ['refs/heads/main', 'L1', { force: true }],
    ]);
    expect(mocks.checkout.mock.calls).toEqual([['R'], ['main']]);
  });

  it('restores localOid when the final branch checkout fails', async () => {
    let mainCheckouts = 0;
    const { git, options, mocks, state } = makeDivergentReplay({
      checkout: (ref) => {
        if (ref === 'main') {
          mainCheckouts += 1;
          if (mainCheckouts === 1)
            throw new GitError('network', 'final checkout failed');
        }
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    expect(state).toEqual({
      branchOid: 'L1',
      headOid: 'L1',
      attached: true,
    });
    expect(mocks.writeRef.mock.calls).toEqual([
      ['refs/heads/main', 'RP-L1', { force: true }],
      ['refs/heads/main', 'L1', { force: true }],
    ]);
    expect(mocks.checkout.mock.calls).toEqual([['R'], ['main'], ['main']]);
  });

  it('reports conflict without finalizing an independently advanced branch', async () => {
    const { git, options, mocks, state, diagnostics } = makeDivergentReplay({
      replay: (oid, current) => {
        current.headOid = `RP-${oid}`;
        if (oid === 'L1') current.branchOid = 'INDEPENDENT';
      },
    });

    await expect(pullRebase(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
    });
    expect(state).toEqual({
      branchOid: 'INDEPENDENT',
      headOid: 'RP-L1',
      attached: false,
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
    expect(mocks.checkout.mock.calls).toEqual([['R']]);
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'rebase recovery skipped' }),
    );
  });

  it('does not overwrite an independent tip and redacts the skipped recovery diagnostic', async () => {
    const credentials = {
      username: 'skip-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const independentOid = `INDEPENDENT-${forms.join('|')}`;
    const { git, options, mocks, state, diagnostics } = makeDivergentReplay({
      replay: (oid, current) => {
        if (oid === 'L2') {
          current.headOid = 'RP2';
          return;
        }
        current.branchOid = independentOid;
        throw new GitError(
          'auth',
          `original replay failure ${forms.join('|')}`,
        );
      },
    });

    await expect(pullRebase(git, { ...options, credentials })).resolves.toEqual(
      { ok: false, error: 'auth' },
    );
    expect(state.branchOid).toBe(independentOid);
    expect(state.attached).toBe(false);
    expect(mocks.writeRef).not.toHaveBeenCalled();
    expect(mocks.checkout.mock.calls).toEqual([['R']]);
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'rebase recovery skipped' }),
    );
    const serialized = JSON.stringify(diagnostics.emit.mock.calls);
    for (const form of forms) expect(serialized).not.toContain(form);
  });

  it('preserves the original conflict and redacts credentials when recovery fails', async () => {
    const credentials = {
      username: 'recovery-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const { git, options, mocks, state, diagnostics } = makeDivergentReplay({
      replay: () => {
        throw new GitError(
          'conflict',
          `original replay conflict ${forms.join('|')}`,
        );
      },
      checkout: (ref) => {
        if (ref === 'main')
          throw new GitError(
            'network',
            `recovery checkout failed ${forms.join('|')}`,
          );
      },
    });

    await expect(pullRebase(git, { ...options, credentials })).resolves.toEqual(
      { ok: false, error: 'conflict' },
    );
    expect(state).toEqual({
      branchOid: 'L1',
      headOid: 'R',
      attached: false,
    });
    expect(mocks.writeRef).not.toHaveBeenCalled();
    expect(mocks.checkout).toHaveBeenCalledTimes(2);
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'rebase recovery failed' }),
    );
    const serialized = JSON.stringify(diagnostics.emit.mock.calls);
    for (const form of forms) expect(serialized).not.toContain(form);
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
