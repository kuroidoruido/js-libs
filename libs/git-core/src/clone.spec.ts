import { describe, expect, it, vi } from 'vitest';
import { cloneRepository } from './clone';
import { GitPort, type CloneOptions, type ServerRef } from './contracts';
import { expandDiagnosticSecrets } from './diagnostic-secrets';
import { GitError } from './errors';
import { FakeGitPort } from './testing/fake-git-port';

const REQUEST = {
  remoteUrl: 'https://example.invalid/fixture/repo.git',
  repoUsername: 'fixture-user',
  token: 'FAKE_TOKEN_NOT_A_SECRET',
} as const;
const CREDS = { username: REQUEST.repoUsername, password: REQUEST.token };

function makeClone(overrides: Record<string, unknown> = {}) {
  const git = new FakeGitPort();
  const diagnostics = { emit: vi.fn() };
  const mocks: Record<string, ReturnType<typeof vi.fn>> = {
    resetRepository: vi.fn().mockResolvedValue(undefined),
    listServerRefs: vi.fn().mockResolvedValue([]),
    initRepo: vi.fn().mockResolvedValue(undefined),
    addRemote: vi.fn().mockResolvedValue(undefined),
    fetch: vi.fn().mockResolvedValue(undefined),
    listRefs: vi.fn().mockResolvedValue([]),
    resolveRef: vi.fn().mockResolvedValue('oid-remote'),
    writeRef: vi.fn().mockResolvedValue(undefined),
    checkout: vi.fn().mockResolvedValue(undefined),
    currentBranch: vi.fn().mockResolvedValue(null),
  };
  Object.assign(git, mocks, overrides);
  Object.assign(mocks, overrides);
  const options: CloneOptions = {
    remoteUrl: REQUEST.remoteUrl,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'inku-kami',
    resetRepository: mocks.resetRepository as () => Promise<void>,
    diagnostics,
  };
  return { git, options, mocks, diagnostics };
}

function withRefs(
  refs: readonly ServerRef[],
  overrides: Record<string, unknown> = {},
) {
  const setup = makeClone(overrides);
  setup.mocks.listServerRefs.mockResolvedValue([...refs]);
  return setup;
}

describe('cloneRepository', () => {
  it('selects the branch advertised by remote HEAD and performs the manual clone steps', async () => {
    const { git, options, mocks } = withRefs(
      [
        { ref: 'HEAD', oid: 'oid-trunk' },
        { ref: 'refs/heads/main', oid: 'oid-main' },
        { ref: 'refs/heads/trunk', oid: 'oid-trunk' },
      ],
      {
        resolveRef: vi.fn().mockResolvedValue('oid-trunk'),
        currentBranch: vi.fn().mockResolvedValue('trunk'),
      },
    );

    await expect(cloneRepository(git, options)).resolves.toEqual({
      ok: true,
      branch: 'trunk',
    });
    expect(mocks.resetRepository).toHaveBeenCalledTimes(1);
    expect(mocks.listServerRefs).toHaveBeenCalledWith(REQUEST.remoteUrl, CREDS);
    expect(mocks.initRepo).toHaveBeenCalledWith('trunk');
    expect(mocks.addRemote).toHaveBeenCalledWith(REQUEST.remoteUrl, {
      remoteName: 'origin',
    });
    expect(mocks.fetch).toHaveBeenCalledWith('trunk', CREDS, {
      tags: false,
      remoteName: 'origin',
    });
    expect(mocks.resolveRef).toHaveBeenCalledWith('refs/remotes/origin/trunk');
    expect(mocks.writeRef.mock.calls).toEqual([
      ['refs/heads/trunk', 'oid-trunk', { force: true }],
      ['HEAD', 'ref: refs/heads/trunk', { symbolic: true, force: true }],
    ]);
    expect(mocks.checkout).toHaveBeenCalledWith('trunk');
  });

  const fallbacks = [
    {
      name: 'main',
      refs: [
        { ref: 'HEAD', oid: 'oid-unmatched' },
        { ref: 'refs/heads/develop', oid: 'oid-develop' },
        { ref: 'refs/heads/main', oid: 'oid-main' },
      ],
      branch: 'main',
    },
    {
      name: 'master',
      refs: [
        { ref: 'HEAD', oid: 'oid-unmatched' },
        { ref: 'refs/heads/develop', oid: 'oid-develop' },
        { ref: 'refs/heads/master', oid: 'oid-master' },
      ],
      branch: 'master',
    },
    {
      name: 'first advertised branch',
      refs: [
        { ref: 'HEAD', oid: 'oid-unmatched' },
        { ref: 'refs/heads/develop', oid: 'oid-develop' },
        { ref: 'refs/heads/feature', oid: 'oid-feature' },
      ],
      branch: 'develop',
    },
  ] as const;

  for (const fallback of fallbacks) {
    it(`falls back to ${fallback.name}`, async () => {
      const { git, options, mocks } = withRefs(fallback.refs);
      await expect(cloneRepository(git, options)).resolves.toEqual({
        ok: true,
        branch: fallback.branch,
      });
      expect(mocks.initRepo).toHaveBeenCalledWith(fallback.branch);
      expect(mocks.fetch).toHaveBeenCalledWith(fallback.branch, CREDS, {
        tags: false,
        remoteName: 'origin',
      });
      expect(mocks.checkout).toHaveBeenCalledWith(fallback.branch);
    });
  }

  it('rejects an empty repository before starting the manual clone', async () => {
    const { git, options, mocks } = withRefs([
      { ref: 'HEAD', oid: 'oid-unmatched' },
    ]);
    await expect(cloneRepository(git, options)).resolves.toEqual({
      ok: false,
      error: 'not-found',
      detail: 'error.clone.emptyRepo',
    });
    expect(mocks.initRepo).not.toHaveBeenCalled();
    expect(mocks.addRemote).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  const errors = [
    { kind: 'auth', expected: 'auth' },
    { kind: 'not-found', expected: 'not-found' },
    { kind: 'network', expected: 'network' },
    { kind: 'internal', expected: 'internal' },
  ] as const;

  for (const error of errors) {
    it(`maps GitError(${error.kind}) to ${error.expected}`, async () => {
      const { git, options } = makeClone({
        listServerRefs: vi
          .fn()
          .mockRejectedValue(new GitError(error.kind, 'fixture failure')),
      });
      await expect(cloneRepository(git, options)).resolves.toEqual({
        ok: false,
        error: error.expected,
        detail: error.kind === 'internal' ? 'fixture failure' : undefined,
      });
    });
  }

  it('maps an unexpected exception to internal with its message', async () => {
    const { git, options } = makeClone({
      listServerRefs: vi
        .fn()
        .mockRejectedValue(new Error('unexpected fixture error')),
    });
    await expect(cloneRepository(git, options)).resolves.toEqual({
      ok: false,
      error: 'internal',
      detail: 'unexpected fixture error',
    });
  });

  it('propagates a custom remote and namespace to primitives and diagnostics', async () => {
    const { git, options, mocks, diagnostics } = withRefs([
      { ref: 'HEAD', oid: 'oid-main' },
      { ref: 'refs/heads/main', oid: 'oid-main' },
    ]);

    await expect(
      cloneRepository(git, {
        ...options,
        remoteName: 'upstream',
        namespace: 'notes',
      }),
    ).resolves.toEqual({ ok: true, branch: 'main' });
    expect(mocks.addRemote).toHaveBeenCalledWith(REQUEST.remoteUrl, {
      remoteName: 'upstream',
    });
    expect(mocks.fetch).toHaveBeenCalledWith('main', CREDS, {
      tags: false,
      remoteName: 'upstream',
    });
    expect(mocks.resolveRef).toHaveBeenCalledWith('refs/remotes/upstream/main');
    for (const call of diagnostics.emit.mock.calls)
      expect(call[0].namespace).toBe('notes');
  });

  it('redacts fake tokens from URLs, errors and serialized diagnostics', async () => {
    const { git, options, diagnostics } = makeClone({
      listServerRefs: vi
        .fn()
        .mockRejectedValue(new Error('failure FAKE_TOKEN_NOT_A_SECRET')),
    });

    await cloneRepository(git, {
      ...options,
      remoteUrl: 'https://example.invalid/FAKE_TOKEN_NOT_A_SECRET/repo.git',
    });
    expect(JSON.stringify(diagnostics.emit.mock.calls)).not.toContain(
      'FAKE_TOKEN_NOT_A_SECRET',
    );
  });

  it('redacts both credential fields and expanded forms without changing the outcome', async () => {
    const credentials = {
      username: 'clone-user+ü@example',
      password: 'päss🔐',
    };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const remoteUrl = `https://${encodeURIComponent(credentials.username)}:${encodeURIComponent(credentials.password)}@example.invalid/repo.git`;
    const { git, options, mocks, diagnostics } = makeClone({
      listServerRefs: vi
        .fn()
        .mockRejectedValue(new GitError('network', forms.join('|'))),
    });

    await expect(
      cloneRepository(git, { ...options, credentials, remoteUrl }),
    ).resolves.toEqual({ ok: false, error: 'network', detail: undefined });
    expect(mocks.listServerRefs).toHaveBeenCalledWith(remoteUrl, credentials);

    const entries = diagnostics.emit.mock.calls.map(([entry]) => entry);
    expect(entries[0].details).toEqual({
      url: 'https://[redacted]:[redacted]@example.invalid/repo.git',
      repoUsername: '[redacted]',
      hasToken: true,
    });
    const serialized = JSON.stringify(entries);
    for (const form of forms) expect(serialized).not.toContain(form);
  });

  it('uses empty fallback for marker collisions without changing clone inputs or outcome', async () => {
    const credentials = { username: 'red', password: 'acted' };
    const forms = expandDiagnosticSecrets([
      credentials.username,
      credentials.password,
    ]);
    const remoteUrl = 'https://red:acted@example.invalid/repo.git';
    const { git, options, mocks, diagnostics } = makeClone({
      listServerRefs: vi
        .fn()
        .mockRejectedValue(new GitError('network', `fatal ${remoteUrl}`)),
    });

    await expect(
      cloneRepository(git, { ...options, credentials, remoteUrl }),
    ).resolves.toEqual({ ok: false, error: 'network', detail: undefined });
    expect(mocks.listServerRefs).toHaveBeenCalledWith(remoteUrl, credentials);

    const entries = diagnostics.emit.mock.calls.map(([entry]) => entry);
    expect(entries[0].details).toEqual({
      url: 'https://:@example.invalid/repo.git',
      repoUsername: '',
      hasToken: true,
    });
    const errorEntry = entries[entries.length - 1];
    expect(errorEntry.details.url).toBe('https://:@example.invalid/repo.git');
    expect((errorEntry.error as { message: string }).message).toBe(
      'fatal https://:@example.invalid/repo.git',
    );
    const serialized = JSON.stringify(entries);
    for (const form of forms) expect(serialized).not.toContain(form);
  });

  it('runs the README fake-port example', async () => {
    const port = Object.create(GitPort.prototype) as GitPort;
    Object.assign(port, {
      listServerRefs: async () => [
        { ref: 'HEAD', oid: 'abc' },
        { ref: 'refs/heads/main', oid: 'abc' },
      ],
      initRepo: async () => {},
      addRemote: async () => {},
      fetch: async () => {},
      listRefs: async () => ['refs/remotes/origin/main'],
      resolveRef: async () => 'abc',
      writeRef: async () => {},
      checkout: async () => {},
      currentBranch: async () => 'main',
    });

    const outcome = await cloneRepository(port, {
      remoteUrl: 'https://example.invalid/repo.git',
      credentials: { username: 'fixture', password: 'FAKE_TOKEN_NOT_A_SECRET' },
      remoteName: 'origin',
      namespace: 'docs',
      resetRepository: async () => {},
    });
    expect(outcome).toEqual({ ok: true, branch: 'main' });
  });
});
