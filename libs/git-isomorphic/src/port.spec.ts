import type {
  Credentials,
  DiagnosticEntry,
  DiagnosticObserver,
} from '@anthonypena/git-core';
import type {
  GitHttpRequest,
  GitHttpResponse,
  HttpClient,
} from 'isomorphic-git';
import { beforeEach, expect, test, vi } from 'vitest';

// Pure Node tests with every Git/HTTP boundary mocked: no network or emulator is used.
const mocks = vi.hoisted(() => ({
  git: {
    listFiles: vi.fn(),
    listServerRefs: vi.fn(),
    fetch: vi.fn(),
    push: vi.fn(),
    init: vi.fn(),
    addRemote: vi.fn(),
    listRefs: vi.fn(),
    resolveRef: vi.fn(),
    writeRef: vi.fn(),
    checkout: vi.fn(),
    currentBranch: vi.fn(),
    findMergeBase: vi.fn(),
    log: vi.fn(),
    cherryPick: vi.fn(),
    getConfig: vi.fn(),
    readCommit: vi.fn(),
    statusMatrix: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
    commit: vi.fn(),
  },
}));

vi.mock('isomorphic-git', () => ({ default: mocks.git }));

import {
  createGitPort,
  type GitFsClient,
  type IsomorphicGitPort,
} from './port';

const CREDS: Credentials = {
  username: 'fixture-user',
  password: 'FAKE_TOKEN_NOT_A_SECRET',
};
const ORIGINAL_COMMITTER = {
  name: 'Original User',
  email: 'original@example.com',
};
const DIR = '/tmp/fixture/work';
const GITDIR = '/tmp/fixture/repo.git';

function fakeFsClient(): GitFsClient {
  const fn = () => Promise.resolve(undefined);
  return {
    promises: {
      readFile: fn,
      writeFile: fn,
      unlink: fn,
      readdir: fn,
      mkdir: fn,
      rmdir: fn,
      stat: fn,
      lstat: fn,
    },
  };
}

function fakeHttpClient(): HttpClient {
  return {
    request: vi.fn<(req: GitHttpRequest) => Promise<GitHttpResponse>>(),
  };
}

interface FactoryOverrides {
  readonly fs?: GitFsClient;
  readonly http?: HttpClient;
  readonly dir?: string;
  readonly gitdir?: string;
  readonly remoteName?: string;
  readonly namespace?: string;
  readonly diagnostics?: DiagnosticObserver;
}

function make(overrides: FactoryOverrides = {}): {
  port: IsomorphicGitPort;
  fs: GitFsClient;
  http: HttpClient;
} {
  const fs = overrides.fs ?? fakeFsClient();
  const http = overrides.http ?? fakeHttpClient();
  const port = createGitPort({
    fs,
    http,
    dir: overrides.dir ?? DIR,
    gitdir: overrides.gitdir ?? GITDIR,
    remoteName: overrides.remoteName ?? 'origin',
    namespace: overrides.namespace ?? 'fixture',
    diagnostics: overrides.diagnostics,
  });
  return { port, fs, http };
}

function repoArgs(fs: GitFsClient, dir = DIR, gitdir = GITDIR) {
  return { fs, dir, gitdir };
}

function mockOriginalCommit() {
  mocks.git.readCommit.mockResolvedValue({
    commit: {
      committer: {
        ...ORIGINAL_COMMITTER,
        timestamp: 123,
        timezoneOffset: 60,
      },
    },
  });
}

function makeObserver(): {
  entries: DiagnosticEntry[];
  observer: DiagnosticObserver;
} {
  const entries: DiagnosticEntry[] = [];
  return { entries, observer: { emit: (entry) => entries.push(entry) } };
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const method of Object.values(mocks.git))
    method.mockResolvedValue(undefined);
  mocks.git.getConfig.mockImplementation(({ path }: { path: string }) =>
    Promise.resolve(
      path === 'user.name' ? 'Fixture User' : 'fixture@localhost',
    ),
  );
  mocks.git.listFiles.mockResolvedValue([]);
  mocks.git.listServerRefs.mockResolvedValue([]);
  mocks.git.listRefs.mockResolvedValue([]);
  mocks.git.resolveRef.mockResolvedValue('oid');
  mocks.git.currentBranch.mockResolvedValue('main');
  mocks.git.findMergeBase.mockResolvedValue([]);
  mocks.git.log.mockResolvedValue([]);
  mocks.git.statusMatrix.mockResolvedValue([]);
});

test('custom identity: every operation uses the injected dir, gitdir, default remote and namespace', async () => {
  const { entries, observer } = makeObserver();
  const { port, fs, http } = make({
    dir: '/custom/work',
    gitdir: '/custom/repo.git',
    remoteName: 'upstream',
    namespace: 'notes',
    diagnostics: observer,
  });
  const custom = repoArgs(fs, '/custom/work', '/custom/repo.git');

  await port.initRepo('trunk');
  expect(mocks.git.init).toHaveBeenCalledWith({
    ...custom,
    defaultBranch: 'trunk',
  });

  await port.listWorkFiles();
  expect(mocks.git.listFiles).toHaveBeenCalledWith(custom);

  await port.fetch('main', CREDS);
  expect(mocks.git.fetch).toHaveBeenCalledWith(
    expect.objectContaining({ ...custom, http, remote: 'upstream' }),
  );

  await port.push('main', CREDS);
  expect(mocks.git.push).toHaveBeenCalledWith(
    expect.objectContaining({ ...custom, http, remote: 'upstream' }),
  );

  await port.addRemote('https://example.invalid/fixture/repo.git');
  expect(mocks.git.addRemote).toHaveBeenCalledWith(
    expect.objectContaining({ ...custom, remote: 'upstream' }),
  );

  // The injected namespace reaches the emitted diagnostics.
  mocks.git.listFiles.mockRejectedValueOnce(new Error('fixture failure'));
  await expect(port.listWorkFiles()).rejects.toMatchObject({
    name: 'GitError',
  });
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ namespace: 'notes', level: 'error' });
});

test('every repository primitive passes both dir and gitdir to isomorphic-git', async () => {
  const { port, fs } = make();

  await port.listWorkFiles();
  await port.initRepo('main');
  await port.addRemote('https://example.invalid/fixture/repo.git');
  await port.fetch('main', CREDS);
  await port.push('main', CREDS);
  await port.listRefs('refs/heads');
  await port.resolveRef('HEAD');
  await port.resolveRefOrNull('HEAD');
  await port.writeRef('refs/heads/main', 'oid');
  await port.checkout('main');
  await port.currentBranch();
  await port.findMergeBase(['A', 'B']);
  await port.log('HEAD');
  await port.logPath('HEAD', 'books/');
  await port.cherryPick('abc');
  await port.statusMatrix();
  await port.addFile('a.md');
  await port.removeFile('b.md');
  await port.commit('message', {
    name: 'fixture-user',
    email: 'fixture-user@localhost',
  });

  const calls = Object.values(mocks.git).flatMap((method) => method.mock.calls);
  expect(calls.length).toBeGreaterThanOrEqual(19);
  for (const [args] of calls) {
    expect(args).toMatchObject({ fs, dir: DIR, gitdir: GITDIR });
  }
});

test('a per-call remote override wins for one operation while others keep the default', async () => {
  const { port } = make();

  await port.fetch('main', CREDS, { remoteName: 'upstream' });
  await port.fetch('main', CREDS);
  await port.push('main', CREDS, { remoteName: 'upstream' });
  await port.push('main', CREDS);
  await port.addRemote('https://example.invalid/a.git', {
    remoteName: 'upstream',
  });
  await port.addRemote('https://example.invalid/b.git');

  const [fetchOverride, fetchDefault] = mocks.git.fetch.mock.calls.map(
    (c) => c[0],
  );
  expect(fetchOverride).toMatchObject({ remote: 'upstream' });
  expect(fetchDefault).toMatchObject({ remote: 'origin' });
  const [pushOverride, pushDefault] = mocks.git.push.mock.calls.map(
    (c) => c[0],
  );
  expect(pushOverride).toMatchObject({ remote: 'upstream' });
  expect(pushDefault).toMatchObject({ remote: 'origin' });
  const [addOverride, addDefault] = mocks.git.addRemote.mock.calls.map(
    (c) => c[0],
  );
  expect(addOverride).toMatchObject({ remote: 'upstream' });
  expect(addDefault).toMatchObject({ remote: 'origin' });
});

test('listServerRefs uses protocol v1, the injected HTTP client, and the supplied credentials', async () => {
  const refs = [{ ref: 'HEAD', oid: 'oid-head' }];
  mocks.git.listServerRefs.mockResolvedValue(refs);
  const { port, http } = make();
  const url = 'https://example.invalid/fixture/repo.git';

  await expect(port.listServerRefs(url, CREDS)).resolves.toBe(refs);
  const args = mocks.git.listServerRefs.mock.calls[0][0];
  expect(args).toEqual({
    http,
    url,
    onAuth: expect.any(Function),
    protocolVersion: 1,
  });
  expect(args.onAuth()).toEqual(CREDS);
});

test('fetch and push pass repo paths, remote, refs, auth, and optional tags', async () => {
  const { port, fs, http } = make();
  await port.fetch('main', CREDS);
  await port.fetch('develop', CREDS, { tags: false });
  await port.fetch('develop', CREDS, { tags: true });
  await port.push('main', CREDS);

  const [first, second, third] = mocks.git.fetch.mock.calls.map(
    (call) => call[0],
  );
  expect(first).toEqual({
    ...repoArgs(fs),
    http,
    remote: 'origin',
    ref: 'main',
    singleBranch: true,
    onAuth: expect.any(Function),
  });
  expect(first).not.toHaveProperty('tags');
  expect(first.onAuth()).toEqual(CREDS);
  expect(second).toMatchObject({
    ref: 'develop',
    tags: false,
    singleBranch: true,
  });
  expect(third).toMatchObject({
    ref: 'develop',
    tags: true,
    singleBranch: true,
  });
  expect(second).toMatchObject(repoArgs(fs));
  expect(third).toMatchObject(repoArgs(fs));

  const push = mocks.git.push.mock.calls[0][0];
  expect(push).toEqual({
    ...repoArgs(fs),
    http,
    remote: 'origin',
    ref: 'main',
    onAuth: expect.any(Function),
  });
  expect(push.onAuth()).toEqual(CREDS);
});

test('initRepo and addRemote preserve the default branch and remote URL', async () => {
  const { port, fs } = make();
  await port.initRepo('trunk');
  await port.addRemote('https://example.invalid/fixture/repo.git');

  expect(mocks.git.init).toHaveBeenCalledWith({
    ...repoArgs(fs),
    defaultBranch: 'trunk',
  });
  expect(mocks.git.addRemote).toHaveBeenCalledWith({
    ...repoArgs(fs),
    remote: 'origin',
    url: 'https://example.invalid/fixture/repo.git',
  });
});

test('ref, checkout, branch, and merge-base primitives preserve their arguments', async () => {
  const { port, fs } = make();
  mocks.git.listRefs.mockResolvedValue(['refs/heads/main']);
  mocks.git.resolveRef.mockResolvedValue('oid-main');
  mocks.git.currentBranch
    .mockResolvedValueOnce('main')
    .mockResolvedValueOnce(undefined);
  mocks.git.findMergeBase.mockResolvedValue(['base']);

  await expect(port.listRefs('refs/heads')).resolves.toEqual([
    'refs/heads/main',
  ]);
  expect(mocks.git.listRefs).toHaveBeenCalledWith({
    ...repoArgs(fs),
    filepath: 'refs/heads',
  });
  await expect(port.resolveRef('HEAD')).resolves.toBe('oid-main');
  expect(mocks.git.resolveRef).toHaveBeenCalledWith({
    ...repoArgs(fs),
    ref: 'HEAD',
  });

  await port.writeRef('refs/heads/main', 'oid-main');
  await port.writeRef('HEAD', 'ref: refs/heads/main', {
    symbolic: true,
    force: true,
  });
  expect(mocks.git.writeRef.mock.calls).toEqual([
    [
      {
        ...repoArgs(fs),
        ref: 'refs/heads/main',
        value: 'oid-main',
        symbolic: undefined,
        force: undefined,
      },
    ],
    [
      {
        ...repoArgs(fs),
        ref: 'HEAD',
        value: 'ref: refs/heads/main',
        symbolic: true,
        force: true,
      },
    ],
  ]);

  await port.checkout('main');
  expect(mocks.git.checkout).toHaveBeenCalledWith({
    ...repoArgs(fs),
    ref: 'main',
    force: true,
  });
  await expect(port.currentBranch()).resolves.toBe('main');
  await expect(port.currentBranch()).resolves.toBeNull();
  expect(mocks.git.currentBranch).toHaveBeenCalledWith({
    ...repoArgs(fs),
    fullname: false,
  });

  await expect(port.findMergeBase(['A', 'B'])).resolves.toEqual(['base']);
  expect(mocks.git.findMergeBase).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oids: ['A', 'B'],
  });
});

test('resolveRefOrNull returns the oid or null when resolution fails, without a failure diagnostic', async () => {
  const { entries, observer } = makeObserver();
  const { port } = make({ diagnostics: observer });
  mocks.git.resolveRef
    .mockResolvedValueOnce('oid-main')
    .mockRejectedValueOnce(new Error('missing ref'));

  await expect(port.resolveRefOrNull('refs/heads/main')).resolves.toBe(
    'oid-main',
  );
  await expect(port.resolveRefOrNull('refs/heads/missing')).resolves.toBeNull();
  expect(mocks.git.resolveRef).toHaveBeenCalledTimes(2);
  // A nullable miss is normal control flow: no error entry is emitted.
  expect(entries).toHaveLength(0);
});

test('currentBranch surfaces failures instead of normalizing them to null', async () => {
  const { port } = make();
  const raw = Object.assign(new Error('fixture head failure'), {
    data: { statusCode: 500 },
  });
  mocks.git.currentBranch.mockRejectedValue(raw);

  await expect(port.currentBranch()).rejects.toMatchObject({
    name: 'GitError',
    kind: 'network',
    message: 'fixture head failure',
    cause: raw,
  });
});

test('resolveRef surfaces failures instead of returning null', async () => {
  const { port } = make();
  const raw = new Error('fixture missing ref');
  mocks.git.resolveRef.mockRejectedValue(raw);

  await expect(port.resolveRef('refs/heads/missing')).rejects.toMatchObject({
    name: 'GitError',
    kind: 'internal',
    message: 'fixture missing ref',
    cause: raw,
  });
});

test('log and logPath preserve newest-first order, map timestamps to milliseconds, trim messages, and apply optional path filters', async () => {
  const { port, fs } = make();
  mocks.git.log
    .mockResolvedValueOnce([
      {
        oid: 'abc',
        commit: {
          committer: { timestamp: 1_700_000_000 },
          message: '  First message\n\n',
        },
      },
      {
        oid: 'def',
        commit: {
          committer: { timestamp: 1_699_999_999 },
          message: ' Older message ',
        },
      },
    ])
    .mockResolvedValueOnce([
      {
        oid: 'def',
        commit: { committer: { timestamp: 1 }, message: ' Path message \n' },
      },
    ])
    .mockResolvedValueOnce([]);

  // Transport order (newest first) is preserved.
  await expect(port.log('HEAD')).resolves.toEqual([
    { oid: 'abc', committedAt: 1_700_000_000_000, message: 'First message' },
    { oid: 'def', committedAt: 1_699_999_999_000, message: 'Older message' },
  ]);
  await expect(port.logPath('HEAD', 'books/')).resolves.toEqual([
    { oid: 'def', committedAt: 1000, message: 'Path message' },
  ]);
  await expect(port.logPath('HEAD', '')).resolves.toEqual([]);

  expect(mocks.git.log.mock.calls[0][0]).toEqual({
    ...repoArgs(fs),
    ref: 'HEAD',
  });
  // One trailing slash is stripped from a nonempty prefix.
  expect(mocks.git.log.mock.calls[1][0]).toEqual({
    ...repoArgs(fs),
    ref: 'HEAD',
    filepath: 'books',
  });
  // An empty prefix is omitted from the underlying query entirely.
  expect(mocks.git.log.mock.calls[2][0]).toEqual({
    ...repoArgs(fs),
    ref: 'HEAD',
  });
  expect(mocks.git.log.mock.calls[2][0]).not.toHaveProperty('filepath');
});

test('listWorkFiles returns repository-relative files from the injected directories', async () => {
  const { port, fs } = make();
  mocks.git.listFiles.mockResolvedValue(['2026.md', 'books/2026.md']);

  await expect(port.listWorkFiles()).resolves.toEqual([
    '2026.md',
    'books/2026.md',
  ]);
  expect(mocks.git.listFiles).toHaveBeenCalledWith(repoArgs(fs));
});

test('cherry-pick, status, staging, removal, and commit pass the Git primitives through', async () => {
  const { port, fs } = make();
  const rows = [['2026.md', 0, 2, 0] as const];
  mocks.git.statusMatrix.mockResolvedValue(rows);
  const author = { name: 'fixture-user', email: 'fixture-user@localhost' };

  await port.cherryPick('abc');
  expect(mocks.git.cherryPick).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oid: 'abc',
  });
  await expect(port.statusMatrix()).resolves.toBe(rows);
  expect(mocks.git.statusMatrix).toHaveBeenCalledWith(repoArgs(fs));
  await port.addFile('2026.md');
  expect(mocks.git.add).toHaveBeenCalledWith({
    ...repoArgs(fs),
    filepath: '2026.md',
  });
  await port.removeFile('old.md');
  expect(mocks.git.remove).toHaveBeenCalledWith({
    ...repoArgs(fs),
    filepath: 'old.md',
  });
  await port.commit('fixture message', author);
  expect(mocks.git.commit).toHaveBeenCalledWith({
    ...repoArgs(fs),
    message: 'fixture message',
    author,
  });
});

test('cherry-pick uses original committer name/email with fresh metadata when identity is absent', async () => {
  const { port, fs } = make();
  mocks.git.getConfig.mockResolvedValue(undefined);
  mockOriginalCommit();

  await port.cherryPick('abc');

  expect(mocks.git.getConfig).toHaveBeenNthCalledWith(1, {
    ...repoArgs(fs),
    path: 'user.name',
  });
  expect(mocks.git.readCommit).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oid: 'abc',
  });
  expect(mocks.git.getConfig).toHaveBeenNthCalledWith(2, {
    ...repoArgs(fs),
    path: 'user.email',
  });
  expect(mocks.git.cherryPick).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oid: 'abc',
    committer: ORIGINAL_COMMITTER,
  });
  const committer = mocks.git.cherryPick.mock.calls[0][0].committer;
  expect(committer).not.toHaveProperty('timestamp');
  expect(committer).not.toHaveProperty('timezoneOffset');
});

test('cherry-pick combines the original name with an explicitly configured email', async () => {
  const { port, fs } = make();
  mocks.git.getConfig.mockImplementation(({ path }: { path: string }) =>
    Promise.resolve(
      path === 'user.email' ? 'configured@example.com' : undefined,
    ),
  );
  mockOriginalCommit();

  await port.cherryPick('abc');

  expect(mocks.git.cherryPick).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oid: 'abc',
    committer: {
      name: ORIGINAL_COMMITTER.name,
      email: 'configured@example.com',
    },
  });
});

test('cherry-pick preserves transport resolution when user.name is explicit', async () => {
  const { port, fs } = make();

  await port.cherryPick('abc');

  expect(mocks.git.getConfig).toHaveBeenCalledTimes(1);
  expect(mocks.git.getConfig).toHaveBeenCalledWith({
    ...repoArgs(fs),
    path: 'user.name',
  });
  expect(mocks.git.readCommit).not.toHaveBeenCalled();
  expect(mocks.git.cherryPick).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oid: 'abc',
  });
});

test('cherry-pick treats an explicitly empty user.name as configured', async () => {
  const { port, fs } = make();
  mocks.git.getConfig.mockResolvedValue('');

  await port.cherryPick('abc');

  expect(mocks.git.readCommit).not.toHaveBeenCalled();
  expect(mocks.git.cherryPick).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oid: 'abc',
  });
});

test('cherry-pick preserves an explicitly empty email in the fallback', async () => {
  const { port, fs } = make();
  mocks.git.getConfig.mockImplementation(({ path }: { path: string }) =>
    Promise.resolve(path === 'user.email' ? '' : undefined),
  );
  mockOriginalCommit();

  await port.cherryPick('abc');

  expect(mocks.git.cherryPick).toHaveBeenCalledWith({
    ...repoArgs(fs),
    oid: 'abc',
    committer: { name: ORIGINAL_COMMITTER.name, email: '' },
  });
});

test('operations translate raw failures into git-core GitError objects with their cause', async () => {
  const raw = Object.assign(new Error('fixture forbidden'), {
    data: { statusCode: 403 },
  });
  mocks.git.listFiles.mockRejectedValue(raw);

  await expect(make().port.listWorkFiles()).rejects.toMatchObject({
    name: 'GitError',
    kind: 'auth',
    message: 'fixture forbidden',
    cause: raw,
  });
});

test('a failed operation emits one sanitized error diagnostic without credential values', async () => {
  const { entries, observer } = makeObserver();
  const { port } = make({ namespace: 'notes', diagnostics: observer });
  const raw = Object.assign(
    new Error(`fixture forbidden for ${CREDS.username} with ${CREDS.password}`),
    { data: { statusCode: 403 } },
  );
  mocks.git.fetch.mockRejectedValue(raw);

  await expect(port.fetch('main', CREDS)).rejects.toMatchObject({
    name: 'GitError',
    kind: 'auth',
  });
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    level: 'error',
    namespace: 'notes',
    scope: 'git.fetch',
    message: 'operation failed',
  });
  // Neither supplied credential value may appear in the serialized entry,
  // while the raw message stays preserved on the thrown error.
  const serialized = JSON.stringify(entries[0]);
  expect(serialized).not.toContain(CREDS.username);
  expect(serialized).not.toContain(CREDS.password);
  expect(serialized).toContain('[redacted]');
});

test('serialized failure diagnostics redact both username and password while auth callbacks receive exact credentials', async () => {
  const { entries, observer } = makeObserver();
  const { port } = make({ diagnostics: observer });
  const raw = Object.assign(
    new Error(
      `auth failed for user ${CREDS.username} using token ${CREDS.password}`,
    ),
    { data: { statusCode: 401 } },
  );
  mocks.git.listServerRefs.mockRejectedValue(raw);

  await expect(
    port.listServerRefs('https://example.invalid/fixture/repo.git', CREDS),
  ).rejects.toMatchObject({ name: 'GitError', kind: 'auth' });

  // The auth callback still receives the exact caller-supplied credentials.
  const args = mocks.git.listServerRefs.mock.calls[0][0];
  expect(args.onAuth()).toEqual({
    username: CREDS.username,
    password: CREDS.password,
  });

  // ...but the serialized diagnostic contains neither value.
  expect(entries).toHaveLength(1);
  const serialized = JSON.stringify(entries[0]);
  expect(serialized).not.toContain(CREDS.username);
  expect(serialized).not.toContain(CREDS.password);
});

test('empty credential values are filtered from redaction secrets without breaking diagnostics', async () => {
  const { entries, observer } = makeObserver();
  const { port } = make({ diagnostics: observer });
  const emptyCreds: Credentials = { username: '', password: '' };
  mocks.git.push.mockRejectedValue(new Error('fixture failure'));

  await expect(port.push('main', emptyCreds)).rejects.toMatchObject({
    name: 'GitError',
  });
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ level: 'error', scope: 'git.push' });
});

test('operations fail cleanly without a diagnostics observer', async () => {
  const { port } = make();
  mocks.git.push.mockRejectedValue(new Error('fixture offline'));

  await expect(port.push('main', CREDS)).rejects.toMatchObject({
    name: 'GitError',
    kind: 'internal',
    message: 'fixture offline',
  });
});

test('credential-bearing operations use isolated scoped fs and HTTP clients', async () => {
  const baseFs = fakeFsClient();
  const scopedFs = fakeFsClient();
  const baseHttp = fakeHttpClient();
  const scopedHttp = fakeHttpClient();
  const scopeFs = vi.fn(() => scopedFs);
  const scopeHttp = vi.fn(() => scopedHttp);
  const fs: GitFsClient = { ...baseFs, withDiagnosticSecrets: scopeFs };
  const http: HttpClient & {
    withDiagnosticSecrets: (secrets: readonly string[]) => HttpClient;
  } = { ...baseHttp, withDiagnosticSecrets: scopeHttp };
  const { port } = make({ fs, http });

  mocks.git.fetch.mockImplementation(async (args) => {
    expect(args.fs).toBe(scopedFs);
    expect(args.http).toBe(scopedHttp);
  });
  await port.fetch('main', CREDS);
  expect(scopeFs).toHaveBeenCalledWith([CREDS.username, CREDS.password]);
  expect(scopeHttp).toHaveBeenCalledWith([CREDS.username, CREDS.password]);

  // Local operations have no credential scope and retain the base client.
  await port.initRepo('main');
  expect(mocks.git.init).toHaveBeenCalledWith(expect.objectContaining({ fs }));
  expect(scopeFs).toHaveBeenCalledTimes(1);
  expect(scopeHttp).toHaveBeenCalledTimes(1);
});

test('interleaved credential operations keep isolated diagnostic scopes', async () => {
  const pending: Array<{
    fs: GitFsClient & { readonly diagnosticScope?: readonly string[] };
    resolve: () => void;
  }> = [];
  const fs: GitFsClient = {
    ...fakeFsClient(),
    withDiagnosticSecrets: (secrets) =>
      Object.assign(fakeFsClient(), { diagnosticScope: secrets }),
  };
  const { port } = make({ fs });
  mocks.git.fetch.mockImplementation(
    (args) =>
      new Promise<void>((resolve) => {
        pending.push({ fs: args.fs, resolve });
      }),
  );
  const firstCreds = { username: 'first-user', password: 'FIRST_FAKE_TOKEN' };
  const secondCreds = {
    username: 'second-user',
    password: 'SECOND_FAKE_TOKEN',
  };

  const first = port.fetch('main', firstCreds);
  const second = port.fetch('main', secondCreds);
  expect(pending).toHaveLength(2);
  expect(pending[0]?.fs.diagnosticScope).toEqual([
    firstCreds.username,
    firstCreds.password,
  ]);
  expect(pending[1]?.fs.diagnosticScope).toEqual([
    secondCreds.username,
    secondCreds.password,
  ]);

  // Complete in reverse order: neither operation can overwrite the other's scope.
  pending[1]?.resolve();
  await second;
  pending[0]?.resolve();
  await first;
});
