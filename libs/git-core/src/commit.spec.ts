import { describe, expect, it, vi } from 'vitest';
import { commitAndSync, commitChanges } from './commit';
import { GitPort, type CommitAndSyncOptions } from './contracts';
import { expandDiagnosticSecrets } from './diagnostic-secrets';
import type { DiagnosticEntry } from './diagnostics';
import { GitError } from './errors';
import { FakeGitPort } from './testing/fake-git-port';

const MESSAGE = '2026 - add Fixture Book\n2026 - move Fixture Book to reading';
const AUTHOR = { name: 'fixture-user', email: 'fixture-user@localhost' };
const CREDS = { username: 'fixture-user', password: 'FAKE_TOKEN_NOT_A_SECRET' };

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

function makeCommit(
  overrides: Record<string, unknown> = {},
  optionOverrides: Partial<CommitAndSyncOptions> = {},
) {
  const git = new FakeGitPort();
  const diagnostics = { emit: vi.fn() };
  const mocks: Record<string, ReturnType<typeof vi.fn>> = {
    currentBranch: vi.fn().mockResolvedValue('main'),
    statusMatrix: vi.fn().mockResolvedValue([]),
    addFile: vi.fn().mockResolvedValue(undefined),
    removeFile: vi.fn().mockResolvedValue(undefined),
    commit: vi.fn().mockResolvedValue(undefined),
    fetch: vi.fn().mockResolvedValue(undefined),
    resolveRef: vi.fn().mockResolvedValue('X'),
    resolveRefOrNull: vi.fn().mockResolvedValue('X'),
    writeRef: vi.fn().mockResolvedValue(undefined),
    checkout: vi.fn().mockResolvedValue(undefined),
    findMergeBase: vi.fn().mockResolvedValue(['R']),
    log: vi.fn().mockResolvedValue([]),
    cherryPick: vi.fn().mockResolvedValue(undefined),
    push: vi.fn().mockResolvedValue(undefined),
  };
  Object.assign(git, mocks, overrides);
  Object.assign(mocks, overrides);
  const options: CommitAndSyncOptions = {
    rootPath: 'books',
    message: MESSAGE,
    author: AUTHOR,
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'inku-kami',
    diagnostics,
    ...optionOverrides,
  };
  return { git, options, mocks, diagnostics };
}

function expectGuardToStopWorkflow(
  mocks: Record<string, ReturnType<typeof vi.fn>>,
) {
  for (const method of [
    'statusMatrix',
    'addFile',
    'removeFile',
    'commit',
    'fetch',
    'push',
    'checkout',
    'writeRef',
  ] as const) {
    expect(mocks[method]).not.toHaveBeenCalled();
  }
}

describe('commit workflows', () => {
  it('filters changes to rootPath, stages additions and deletions, and commits with the caller message and author', async () => {
    const { git, options, mocks } = makeCommit({
      statusMatrix: vi.fn().mockResolvedValue([
        ['books/added.md', 0, 2, 0],
        ['books/deleted.md', 1, 0, 1],
        ['books/unchanged.md', 1, 1, 1],
        ['other/ignored.md', 0, 2, 0],
        ['bookshelf/ignored.md', 0, 2, 0],
      ]),
    });

    await expect(commitChanges(git, options)).resolves.toEqual({
      ok: true,
      committed: true,
    });
    expect(mocks.addFile.mock.calls).toEqual([['books/added.md']]);
    expect(mocks.removeFile.mock.calls).toEqual([['books/deleted.md']]);
    expect(mocks.commit).toHaveBeenCalledWith(MESSAGE, AUTHOR);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('retries an already-staged addition after a failed commit', async () => {
    const statusMatrix = vi
      .fn()
      .mockResolvedValueOnce([['books/added.md', 0, 2, 0]])
      .mockResolvedValueOnce([['books/added.md', 0, 2, 2]]);
    const commit = vi
      .fn()
      .mockRejectedValueOnce(new GitError('network', 'fixture commit failure'))
      .mockResolvedValueOnce(undefined);
    const { git, options, mocks } = makeCommit({ statusMatrix, commit });

    await expect(commitChanges(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
    });
    await expect(commitChanges(git, options)).resolves.toEqual({
      ok: true,
      committed: true,
    });
    expect(mocks.addFile).toHaveBeenCalledTimes(2);
    expect(mocks.addFile).toHaveBeenNthCalledWith(2, 'books/added.md');
    expect(mocks.commit).toHaveBeenCalledTimes(2);
  });

  it('reports committed false when only unchanged or out-of-root rows exist', async () => {
    const { git, options, mocks } = makeCommit({
      statusMatrix: vi.fn().mockResolvedValue([
        ['books/unchanged.md', 1, 1, 1],
        ['other/changed.md', 0, 2, 0],
      ]),
    });
    await expect(commitChanges(git, options)).resolves.toEqual({
      ok: true,
      committed: false,
    });
    expect(mocks.addFile).not.toHaveBeenCalled();
    expect(mocks.removeFile).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it('includes changes anywhere when rootPath is empty', async () => {
    const { git, options, mocks } = makeCommit(
      {
        statusMatrix: vi
          .fn()
          .mockResolvedValue([['outside-books/added.md', 0, 2, 0]]),
      },
      { rootPath: '' },
    );
    await expect(commitChanges(git, options)).resolves.toEqual({
      ok: true,
      committed: true,
    });
    expect(mocks.addFile).toHaveBeenCalledWith('outside-books/added.md');
  });

  it('rejects detached HEAD before any commit or sync', async () => {
    const { git, options, mocks, diagnostics } = makeCommit({
      currentBranch: vi.fn().mockResolvedValue(null),
    });

    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
      commitCompleted: false,
    });
    expectGuardToStopWorkflow(mocks);
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'commit-and-sync branch mismatch',
        details: expect.objectContaining({
          expectedBranch: 'main',
          currentBranch: null,
        }),
      }),
    );
  });

  it('rejects a different current branch before any commit or sync', async () => {
    const { git, options, mocks } = makeCommit({
      currentBranch: vi.fn().mockResolvedValue('other'),
    });

    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
      commitCompleted: false,
    });
    expectGuardToStopWorkflow(mocks);
  });

  it('maps branch check failures without committing and redacts diagnostics', async () => {
    const credentials = {
      username: 'branch-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const { git, options, mocks, diagnostics } = makeCommit(
      {
        currentBranch: vi
          .fn()
          .mockRejectedValue(
            new GitError('auth', `branch check failed ${forms.join('|')}`),
          ),
      },
      { credentials },
    );

    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'auth',
      commitCompleted: false,
    });
    expectGuardToStopWorkflow(mocks);
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'commit-and-sync branch check failed',
      }),
    );
    const serialized = JSON.stringify(diagnostics.emit.mock.calls);
    for (const form of forms) expect(serialized).not.toContain(form);
  });

  it('continues commit and sync when currentBranch matches', async () => {
    const { git, options, mocks } = makeCommit();

    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: true,
      committed: false,
      result: 'up-to-date',
    });
    expect(mocks.currentBranch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('does not read currentBranch for standalone commitChanges', async () => {
    const { git, options, mocks } = makeCommit({
      currentBranch: vi
        .fn()
        .mockRejectedValue(new Error('standalone must not check branch')),
      statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
    });

    await expect(commitChanges(git, options)).resolves.toEqual({
      ok: true,
      committed: true,
    });
    expect(mocks.currentBranch).not.toHaveBeenCalled();
    expect(mocks.addFile).toHaveBeenCalledWith('books/added.md');
    expect(mocks.commit).toHaveBeenCalledWith(MESSAGE, AUTHOR);
  });

  it('returns success after a no-op commit phase and synchronization', async () => {
    const { git, options } = makeCommit();
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: true,
      committed: false,
      result: 'up-to-date',
    });
  });

  it('reports a sync failure after a no-op with commitCompleted true', async () => {
    const { git, options, mocks } = makeCommit({
      push: vi.fn().mockRejectedValue(new GitError('network', 'offline')),
    });
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: true,
    });
    expect(mocks.addFile).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('reports a sync failure after one intended commit without repeating it', async () => {
    const { git, options, mocks } = makeCommit({
      statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
      push: vi.fn().mockRejectedValue(new GitError('auth', 'forbidden')),
    });
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'auth',
      commitCompleted: true,
    });
    expect(mocks.addFile).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('retries the sync once after a remote-advance rejection without repeating the commit phase', async () => {
    const { git, options, mocks } = makeCommit({
      statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
      push: vi
        .fn()
        .mockRejectedValueOnce(pushRejectedFixture('not-fast-forward'))
        .mockResolvedValue(undefined),
    });
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(mocks.addFile).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(2);
  });

  it('retains commitCompleted true when the retry pull-rebase conflicts', async () => {
    const { git, options, mocks } = makeCommit({
      statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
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
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
      commitCompleted: true,
    });
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it('retains commitCompleted true after a double remote-advance rejection without recommitting', async () => {
    const { git, options, mocks } = makeCommit({
      statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
      push: vi.fn().mockRejectedValue(pushRejectedFixture('not-fast-forward')),
    });
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'conflict',
      commitCompleted: true,
    });
    expect(mocks.addFile).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(2);
  });

  it('reports commitCompleted false when the commit phase fails', async () => {
    const { git, options, mocks } = makeCommit({
      statusMatrix: vi
        .fn()
        .mockRejectedValue(new GitError('network', 'fixture commit failure')),
    });
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: false,
    });
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('redacts a fake token from commit-phase diagnostics', async () => {
    const token = 'FAKE_COMMIT_TOKEN';
    const { git, options, mocks, diagnostics } = makeCommit(
      {
        statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
        commit: vi
          .fn()
          .mockRejectedValue(new Error(`commit rejected ${token}`)),
      },
      { credentials: { username: 'fixture-user', password: token } },
    );

    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: false,
    });
    expect(mocks.push).not.toHaveBeenCalled();
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        scope: 'git.commitAndSync',
        error: expect.objectContaining({
          message: 'commit rejected [redacted]',
        }),
      }),
    );
    expect(JSON.stringify(diagnostics.emit.mock.calls)).not.toContain(token);
  });

  it('redacts both credential fields in commit-phase diagnostics without changing inputs', async () => {
    const credentials = {
      username: 'commit-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const message = forms.join('|');
    const statusMatrix = vi
      .fn()
      .mockResolvedValue([['books/added.md', 0, 2, 0]]);
    const success = makeCommit({ statusMatrix }, { credentials, message });

    await expect(commitAndSync(success.git, success.options)).resolves.toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(success.mocks.commit).toHaveBeenCalledWith(message, AUTHOR);
    expect(success.mocks.fetch).toHaveBeenCalledWith('main', credentials, {
      remoteName: 'origin',
    });
    expect(success.mocks.push).toHaveBeenCalledWith('main', credentials, {
      remoteName: 'origin',
    });

    const failure = makeCommit(
      {
        statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
        commit: vi
          .fn()
          .mockRejectedValue(new GitError('network', forms.join('|'))),
      },
      { credentials, message },
    );
    await expect(commitAndSync(failure.git, failure.options)).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: false,
    });
    expect(failure.mocks.push).not.toHaveBeenCalled();

    for (const setup of [success, failure]) {
      const serialized = JSON.stringify(setup.diagnostics.emit.mock.calls);
      for (const form of forms) expect(serialized).not.toContain(form);
    }
  });

  it('redacts both credential fields when commit-and-sync catches a thrown sync failure', async () => {
    const credentials = {
      username: 'catch-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const diagnostics = {
      emit: vi.fn((entry: DiagnosticEntry) => {
        if (entry.scope === 'git.push' && entry.level === 'error')
          throw new GitError('network', forms.join('|'));
      }),
    };
    const { git, options, mocks } = makeCommit(
      {
        statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
        push: vi.fn().mockRejectedValue(new Error('fixture push failure')),
      },
      { credentials, diagnostics },
    );

    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: true,
    });
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    const entries = diagnostics.emit.mock.calls.map(([entry]) => entry);
    expect(
      entries.find(
        (entry) =>
          entry.scope === 'git.commitAndSync' && entry.level === 'error',
      ),
    ).toBeDefined();
    const serialized = JSON.stringify(entries);
    for (const form of forms) expect(serialized).not.toContain(form);
  });

  it('leaves credential-less commitChanges diagnostics unchanged', async () => {
    const message = 'commit p%C3%A4ss%F0%9F%94%90 literally';
    const { git, options, diagnostics } = makeCommit(
      {
        statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
      },
      { message },
    );

    await expect(
      commitChanges(git, {
        rootPath: options.rootPath,
        message,
        author: options.author,
        namespace: options.namespace,
        diagnostics,
      }),
    ).resolves.toEqual({ ok: true, committed: true });
    expect(diagnostics.emit.mock.calls[0][0].details.message).toBe(message);
  });

  it('maps a thrown sync failure after a successful commit', async () => {
    const diagnostics = {
      emit: vi.fn((entry: DiagnosticEntry) => {
        if (entry.scope === 'git.push' && entry.level === 'error')
          throw new GitError('auth', 'fixture sync failure');
      }),
    };
    const { git, options, mocks } = makeCommit(
      {
        statusMatrix: vi.fn().mockResolvedValue([['books/added.md', 0, 2, 0]]),
        push: vi.fn().mockRejectedValue(new Error('fixture push failure')),
      },
      { diagnostics },
    );
    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: false,
      error: 'auth',
      commitCompleted: true,
    });
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it('propagates a custom root, author, remote and namespace through commit and sync', async () => {
    const author = { name: 'Camille Dev', email: 'camille@example.invalid' };
    const { git, options, mocks, diagnostics } = makeCommit(
      {
        statusMatrix: vi.fn().mockResolvedValue([
          ['library/added.md', 0, 2, 0],
          ['library-sibling/ignored.md', 0, 2, 0],
          ['other/ignored.md', 0, 2, 0],
        ]),
      },
      {
        rootPath: 'library',
        author,
        remoteName: 'upstream',
        namespace: 'notes',
      },
    );

    await expect(commitAndSync(git, options)).resolves.toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(mocks.addFile.mock.calls).toEqual([['library/added.md']]);
    expect(mocks.commit).toHaveBeenCalledWith(MESSAGE, author);
    expect(mocks.fetch).toHaveBeenCalledWith('main', CREDS, {
      remoteName: 'upstream',
    });
    expect(mocks.push).toHaveBeenCalledWith('main', CREDS, {
      remoteName: 'upstream',
    });
    expect(mocks.writeRef).toHaveBeenCalledWith(
      'refs/remotes/upstream/main',
      'X',
      { force: true },
    );
    for (const call of diagnostics.emit.mock.calls)
      expect(call[0].namespace).toBe('notes');
  });

  it('runs the README commit-and-sync fake-port example', async () => {
    const port = Object.create(GitPort.prototype) as GitPort;
    Object.assign(port, {
      currentBranch: async () => 'main',
      statusMatrix: async () => [['docs/added.md', 0, 2, 0]],
      addFile: async () => {},
      commit: async () => {},
      fetch: async () => {},
      resolveRef: async () => 'abc',
      resolveRefOrNull: async () => 'abc',
      writeRef: async () => {},
      push: async () => {},
    });

    const outcome = await commitAndSync(port, {
      rootPath: 'docs',
      message: 'Update docs',
      author: { name: 'fixture-user', email: 'fixture-user@localhost' },
      branch: 'main',
      credentials: { username: 'fixture', password: 'FAKE_TOKEN_NOT_A_SECRET' },
      remoteName: 'origin',
      namespace: 'docs',
    });
    expect(outcome).toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
  });
});
