import { describe, expect, test, vi } from 'vitest';
import {
  GitPort as CoreGitPort,
  GitError,
  type Commit,
  type CommitAuthor,
  type Credentials,
  type FetchOptions,
  type RemoteCommandOptions,
  type ServerRef,
  type StatusRow,
} from '@anthonypena/git-core';
import type { IsomorphicGitPort } from '@anthonypena/git-isomorphic';
import type { HttpClient } from 'isomorphic-git';
import { createPaths } from './paths';
import type { ExpoFileInfo } from './fs-helpers';
import type { LegacyFileSystem } from './fs';
import {
  composeExpoGitPort,
  createExpoGitPort,
  type ExpoGitPort,
  type ExpoGitPortOptions,
} from './git';

// Composition tests for the /git port through the internal structural-port
// seam. The structural port and the LegacyFS API are injected fakes — no Expo
// module mock and no real network.

const DOCUMENT_DIRECTORY = 'file:///data/user/0/com.foo%40bar/files/Documents/';
const CREDS: Credentials = {
  username: 'fixture-user',
  password: 'FAKE_TOKEN_NOT_A_SECRET',
};
const AUTHOR: CommitAuthor = {
  name: 'Fixture User',
  email: 'fixture@localhost',
};

function makeFakePort() {
  // Type-only mocks (no implementation parameters) so the shared ESLint
  // no-unused-vars rule stays silent; canned results are set below.
  const mocks = {
    listServerRefs:
      vi.fn<(url: string, creds: Credentials) => Promise<ServerRef[]>>(),
    initRepo: vi.fn<(defaultBranch: string) => Promise<void>>(),
    addRemote:
      vi.fn<(url: string, options?: RemoteCommandOptions) => Promise<void>>(),
    fetch:
      vi.fn<
        (
          ref: string,
          creds: Credentials,
          options?: FetchOptions,
        ) => Promise<void>
      >(),
    push: vi.fn<
      (
        ref: string,
        creds: Credentials,
        options?: RemoteCommandOptions,
      ) => Promise<void>
    >(),
    listRefs: vi.fn<(filepath: string) => Promise<string[]>>(),
    resolveRef: vi.fn<(ref: string) => Promise<string>>(),
    resolveRefOrNull: vi.fn<(ref: string) => Promise<string | null>>(),
    writeRef:
      vi.fn<
        (
          ref: string,
          value: string,
          options?: { readonly symbolic?: boolean; readonly force?: boolean },
        ) => Promise<void>
      >(),
    checkout: vi.fn<(ref: string) => Promise<void>>(),
    currentBranch: vi.fn<() => Promise<string | null>>(),
    findMergeBase:
      vi.fn<(oids: readonly [string, string]) => Promise<string[]>>(),
    log: vi.fn<(ref: string) => Promise<Commit[]>>(),
    cherryPick: vi.fn<(oid: string) => Promise<void>>(),
    statusMatrix: vi.fn<() => Promise<StatusRow[]>>(),
    addFile: vi.fn<(filepath: string) => Promise<void>>(),
    removeFile: vi.fn<(filepath: string) => Promise<void>>(),
    commit: vi.fn<(message: string, author: CommitAuthor) => Promise<void>>(),
    listWorkFiles: vi.fn<() => Promise<string[]>>(),
    logPath: vi.fn<(ref: string, pathPrefix: string) => Promise<Commit[]>>(),
  };
  mocks.listServerRefs.mockResolvedValue([{ ref: 'HEAD', oid: 'oid-head' }]);
  mocks.initRepo.mockResolvedValue(undefined);
  mocks.addRemote.mockResolvedValue(undefined);
  mocks.fetch.mockResolvedValue(undefined);
  mocks.push.mockResolvedValue(undefined);
  mocks.listRefs.mockResolvedValue(['refs/heads/main']);
  mocks.resolveRef.mockResolvedValue('oid');
  mocks.resolveRefOrNull.mockResolvedValue('oid');
  mocks.writeRef.mockResolvedValue(undefined);
  mocks.checkout.mockResolvedValue(undefined);
  mocks.currentBranch.mockResolvedValue('main');
  mocks.findMergeBase.mockResolvedValue(['base-oid']);
  mocks.log.mockResolvedValue([{ oid: 'oid', committedAt: 0, message: 'msg' }]);
  mocks.cherryPick.mockResolvedValue(undefined);
  mocks.statusMatrix.mockResolvedValue([['2026.md', 1, 1, 1]]);
  mocks.addFile.mockResolvedValue(undefined);
  mocks.removeFile.mockResolvedValue(undefined);
  mocks.commit.mockResolvedValue(undefined);
  mocks.listWorkFiles.mockResolvedValue(['2026.md']);
  mocks.logPath.mockResolvedValue([
    { oid: 'oid', committedAt: 0, message: 'msg' },
  ]);
  const port: IsomorphicGitPort = mocks;
  return { port, mocks };
}

function makeFakeLegacyFs() {
  const readAsStringAsync =
    vi.fn<(uri: string, options?: { encoding?: string }) => Promise<string>>();
  const writeAsStringAsync =
    vi.fn<
      (
        uri: string,
        contents: string,
        options?: { encoding?: string },
      ) => Promise<void>
    >();
  const makeDirectoryAsync =
    vi.fn<
      (uri: string, options?: { intermediates?: boolean }) => Promise<void>
    >();
  const deleteAsync =
    vi.fn<(uri: string, options?: { idempotent?: boolean }) => Promise<void>>();
  const readDirectoryAsync = vi.fn<(uri: string) => Promise<string[]>>();
  const moveAsync =
    vi.fn<(options: { from: string; to: string }) => Promise<void>>();
  const getInfoAsync = vi.fn<(uri: string) => Promise<ExpoFileInfo>>();
  const legacyFs: LegacyFileSystem = {
    readAsStringAsync,
    writeAsStringAsync,
    makeDirectoryAsync,
    deleteAsync,
    readDirectoryAsync,
    moveAsync,
    getInfoAsync,
  };
  return {
    legacyFs,
    readAsStringAsync,
    writeAsStringAsync,
    makeDirectoryAsync,
    deleteAsync,
    getInfoAsync,
  };
}

function makeComposed() {
  const { port, mocks } = makeFakePort();
  const fake = makeFakeLegacyFs();
  fake.readAsStringAsync.mockResolvedValue('');
  fake.writeAsStringAsync.mockResolvedValue(undefined);
  fake.makeDirectoryAsync.mockResolvedValue(undefined);
  fake.deleteAsync.mockResolvedValue(undefined);
  const paths = createPaths({
    documentDirectory: DOCUMENT_DIRECTORY,
    repoDirName: 'notes',
  });
  const composed = composeExpoGitPort({ port, paths, legacyFs: fake.legacyFs });
  return { composed, mocks, fake, paths };
}

describe('composed port delegation', () => {
  test('every core primitive delegates to the structural port with unchanged arguments and results', async () => {
    const { composed, mocks } = makeComposed();

    await expect(
      composed.listServerRefs('https://example.invalid/repo.git', CREDS),
    ).resolves.toEqual([{ ref: 'HEAD', oid: 'oid-head' }]);
    expect(mocks.listServerRefs).toHaveBeenCalledWith(
      'https://example.invalid/repo.git',
      CREDS,
    );

    await composed.initRepo('main');
    expect(mocks.initRepo).toHaveBeenCalledWith('main');

    await composed.addRemote('https://example.invalid/repo.git', {
      remoteName: 'upstream',
    });
    expect(mocks.addRemote).toHaveBeenCalledWith(
      'https://example.invalid/repo.git',
      {
        remoteName: 'upstream',
      },
    );

    await composed.fetch('main', CREDS, { tags: true });
    expect(mocks.fetch).toHaveBeenCalledWith('main', CREDS, { tags: true });

    await composed.push('main', CREDS, { remoteName: 'upstream' });
    expect(mocks.push).toHaveBeenCalledWith('main', CREDS, {
      remoteName: 'upstream',
    });

    await expect(composed.listRefs('refs/heads/main')).resolves.toEqual([
      'refs/heads/main',
    ]);
    expect(mocks.listRefs).toHaveBeenCalledWith('refs/heads/main');

    await expect(composed.resolveRef('refs/heads/main')).resolves.toBe('oid');
    expect(mocks.resolveRef).toHaveBeenCalledWith('refs/heads/main');

    await expect(composed.resolveRefOrNull('refs/heads/missing')).resolves.toBe(
      'oid',
    );
    expect(mocks.resolveRefOrNull).toHaveBeenCalledWith('refs/heads/missing');

    await composed.writeRef('refs/heads/main', 'oid', { force: true });
    expect(mocks.writeRef).toHaveBeenCalledWith('refs/heads/main', 'oid', {
      force: true,
    });

    await composed.checkout('main');
    expect(mocks.checkout).toHaveBeenCalledWith('main');

    await expect(composed.currentBranch()).resolves.toBe('main');

    await expect(composed.findMergeBase(['a', 'b'])).resolves.toEqual([
      'base-oid',
    ]);
    expect(mocks.findMergeBase).toHaveBeenCalledWith(['a', 'b']);

    await expect(composed.log('refs/heads/main')).resolves.toEqual([
      { oid: 'oid', committedAt: 0, message: 'msg' },
    ]);
    expect(mocks.log).toHaveBeenCalledWith('refs/heads/main');

    await composed.cherryPick('oid');
    expect(mocks.cherryPick).toHaveBeenCalledWith('oid');

    await expect(composed.statusMatrix()).resolves.toEqual([
      ['2026.md', 1, 1, 1],
    ]);

    await composed.addFile('2026.md');
    expect(mocks.addFile).toHaveBeenCalledWith('2026.md');

    await composed.removeFile('2026.md');
    expect(mocks.removeFile).toHaveBeenCalledWith('2026.md');

    await composed.commit('msg', AUTHOR);
    expect(mocks.commit).toHaveBeenCalledWith('msg', AUTHOR);
  });

  test('listWorkFiles and logPath delegate through the same seam', async () => {
    const { composed, mocks } = makeComposed();

    await expect(composed.listWorkFiles()).resolves.toEqual(['2026.md']);
    expect(mocks.listWorkFiles).toHaveBeenCalledTimes(1);

    await expect(
      composed.logPath('refs/heads/main', 'books/'),
    ).resolves.toEqual([{ oid: 'oid', committedAt: 0, message: 'msg' }]);
    expect(mocks.logPath).toHaveBeenCalledWith('refs/heads/main', 'books/');
  });

  test('errors from the structural port pass through unchanged', async () => {
    const { composed, mocks } = makeComposed();
    const failure = new GitError('network', 'fixture network failure');
    mocks.fetch.mockRejectedValue(failure);

    await expect(composed.fetch('main', CREDS)).rejects.toBe(failure);
  });
});

describe('composed port sandbox reset', () => {
  test('resetSandbox creates the repository parent, deletes idempotently, then recreates both directories in order', async () => {
    const { composed, fake, paths } = makeComposed();

    await composed.resetSandbox();

    expect(fake.makeDirectoryAsync.mock.calls).toEqual([
      [paths.toUri(paths.repoDir), { intermediates: true }],
      [paths.toUri(paths.gitDir), { intermediates: true }],
      [paths.toUri(paths.workDir), { intermediates: true }],
    ]);
    expect(fake.deleteAsync.mock.calls).toEqual([
      [paths.toUri(paths.gitDir), { idempotent: true }],
      [paths.toUri(paths.workDir), { idempotent: true }],
    ]);
    // Repository parent creation precedes deletion; deletion precedes recreation.
    const [parentCreate, gitCreate, workCreate] =
      fake.makeDirectoryAsync.mock.invocationCallOrder;
    const [gitDelete, workDelete] = fake.deleteAsync.mock.invocationCallOrder;
    expect(parentCreate).toBeLessThan(gitDelete);
    expect(gitDelete).toBeLessThan(gitCreate);
    expect(workDelete).toBeLessThan(workCreate);
  });

  test('repeated reset completes without an idempotency error', async () => {
    const { composed } = makeComposed();
    await composed.resetSandbox();
    await expect(composed.resetSandbox()).resolves.toBeUndefined();
  });
});

describe('composed port worktree operations', () => {
  test('readWorkFile reads UTF-8 through LegacyFS and returns null on any failure', async () => {
    const { composed, fake, paths } = makeComposed();
    fake.readAsStringAsync
      .mockResolvedValueOnce('content')
      .mockRejectedValueOnce(new Error('missing fixture'));

    await expect(composed.readWorkFile('nested/2026.md')).resolves.toBe(
      'content',
    );
    await expect(composed.readWorkFile('nested/2026.md')).resolves.toBeNull();
    expect(fake.readAsStringAsync).toHaveBeenNthCalledWith(
      1,
      paths.toUri(`${paths.workDir}/nested/2026.md`),
      { encoding: 'utf8' },
    );
  });

  test('writeWorkFile is a direct UTF-8 overwrite without implicit parent creation', async () => {
    const { composed, fake, paths } = makeComposed();

    await composed.writeWorkFile('nested/2026.md', 'next');

    expect(fake.writeAsStringAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/nested/2026.md`),
      'next',
      { encoding: 'utf8' },
    );
    // No implicit parent creation on write.
    expect(fake.makeDirectoryAsync).not.toHaveBeenCalled();
  });

  test('writeWorkFile surfaces a failure as a GitError', async () => {
    const { composed, fake } = makeComposed();
    fake.writeAsStringAsync.mockRejectedValue(
      new Error('fixture write failure'),
    );
    await expect(composed.writeWorkFile('a.md', 'x')).rejects.toBeInstanceOf(
      GitError,
    );
  });

  test('makeWorkDir creates nested directories recursively with parents', async () => {
    const { composed, fake, paths } = makeComposed();

    await composed.makeWorkDir('nested/deep');

    expect(fake.makeDirectoryAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/nested/deep`),
      { intermediates: true },
    );
  });
});

describe('composed port structural compatibility', () => {
  // An app-style extended port defined locally: it mirrors a consumer's own
  // port (core primitives + sandbox, worktree and debug reads) without
  // importing any application class.
  abstract class AppStylePort extends CoreGitPort {
    abstract resetSandbox(): Promise<void>;
    abstract listWorkFiles(): Promise<string[]>;
    abstract readWorkFile(rel: string): Promise<string | null>;
    abstract writeWorkFile(rel: string, content: string): Promise<void>;
    abstract makeWorkDir(rel: string): Promise<void>;
    abstract logPath(ref: string, pathPrefix: string): Promise<Commit[]>;
  }

  test('the composed object satisfies an app-style extended port without importing its class', async () => {
    const { composed } = makeComposed();
    // Compile-time structural proof: no import of the application class.
    const appPort: AppStylePort = composed;
    expect(appPort).toBe(composed);

    await appPort.resetSandbox();
    await expect(appPort.listWorkFiles()).resolves.toEqual(['2026.md']);
    await expect(appPort.readWorkFile('2026.md')).resolves.toBe('');
  });

  test('no singleton is exported: each composition returns a fresh object', () => {
    const a = makeComposed();
    const b = makeComposed();
    expect(a.composed).not.toBe(b.composed);
  });
});

describe('createExpoGitPort factory', () => {
  test('custom composition uses only the caller-supplied identity and injected fakes', async () => {
    const fake = makeFakeLegacyFs();
    fake.readAsStringAsync.mockResolvedValue('');
    fake.writeAsStringAsync.mockResolvedValue(undefined);
    fake.makeDirectoryAsync.mockResolvedValue(undefined);
    fake.deleteAsync.mockResolvedValue(undefined);
    const http: HttpClient = { request: vi.fn() };

    const port = await createExpoGitPort({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'custom-repo',
      remoteName: 'upstream',
      namespace: 'custom',
      legacyFs: fake.legacyFs,
      http,
    });

    // The composed object uses the caller's repository identity.
    await port.resetSandbox();
    expect(fake.makeDirectoryAsync).toHaveBeenCalledWith(
      expect.stringContaining('custom-repo'),
      { intermediates: true },
    );
    // No application identity is hardcoded.
    for (const call of fake.makeDirectoryAsync.mock.calls) {
      expect(String(call[0])).not.toContain('inku-kami');
    }
  });

  test('omitting legacyFs and http uses the documented Expo entry-point defaults', async () => {
    // Injected through the internal defaults seam so the test stays deterministic
    // and never loads the real Expo module under bare Node.
    const fake = makeFakeLegacyFs();
    fake.readAsStringAsync.mockResolvedValue('');
    fake.writeAsStringAsync.mockResolvedValue(undefined);
    fake.makeDirectoryAsync.mockResolvedValue(undefined);
    fake.deleteAsync.mockResolvedValue(undefined);
    const defaultHttp: HttpClient = { request: vi.fn() };
    const loadLegacyFs = vi.fn(async () => fake.legacyFs);
    const createHttp = vi.fn(() => defaultHttp);

    const port = await createExpoGitPort({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
      remoteName: 'origin',
      namespace: 'test',
      defaults: { loadLegacyFs, createHttp },
    });

    expect(loadLegacyFs).toHaveBeenCalledTimes(1);
    expect(createHttp).toHaveBeenCalledTimes(1);
    // The composed port runs on the default LegacyFS.
    await port.resetSandbox();
    expect(fake.makeDirectoryAsync).toHaveBeenCalled();
  });

  test('providing legacyFs and http does not invoke the documented defaults', async () => {
    const fake = makeFakeLegacyFs();
    fake.readAsStringAsync.mockResolvedValue('');
    fake.writeAsStringAsync.mockResolvedValue(undefined);
    fake.makeDirectoryAsync.mockResolvedValue(undefined);
    fake.deleteAsync.mockResolvedValue(undefined);
    const loadLegacyFs = vi.fn(async () => fake.legacyFs);
    const createHttp = vi.fn((): HttpClient => ({ request: vi.fn() }));

    await createExpoGitPort({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
      remoteName: 'origin',
      namespace: 'test',
      legacyFs: fake.legacyFs,
      http: { request: vi.fn() },
      defaults: { loadLegacyFs, createHttp },
    });

    expect(loadLegacyFs).not.toHaveBeenCalled();
    expect(createHttp).not.toHaveBeenCalled();
  });
});

describe('createExpoGitPort overload contract', () => {
  const baseOptions = {
    documentDirectory: DOCUMENT_DIRECTORY,
    repoDirName: 'notes',
    remoteName: 'origin',
    namespace: 'test',
  };

  function makeReadyFake() {
    const fake = makeFakeLegacyFs();
    fake.readAsStringAsync.mockResolvedValue('');
    fake.writeAsStringAsync.mockResolvedValue(undefined);
    fake.makeDirectoryAsync.mockResolvedValue(undefined);
    fake.deleteAsync.mockResolvedValue(undefined);
    return fake;
  }

  test('injected LegacyFS returns a direct ExpoGitPort synchronously (not a Promise)', async () => {
    const fake = makeReadyFake();
    const http: HttpClient = { request: vi.fn() };

    // Compile-time proof: the required-LegacyFS overload returns ExpoGitPort
    // directly. If it returned a Promise (or a Promise union), this assignment
    // would not compile.
    const port: ExpoGitPort = createExpoGitPort({
      ...baseOptions,
      legacyFs: fake.legacyFs,
      http,
    });

    // Runtime proof: a direct object, not a Promise.
    expect(port).not.toBeInstanceOf(Promise);

    // Every delegated primitive and Expo operation is present and callable.
    const methods: readonly (keyof ExpoGitPort)[] = [
      'listServerRefs',
      'initRepo',
      'addRemote',
      'fetch',
      'push',
      'listRefs',
      'resolveRef',
      'resolveRefOrNull',
      'writeRef',
      'checkout',
      'currentBranch',
      'findMergeBase',
      'log',
      'cherryPick',
      'statusMatrix',
      'addFile',
      'removeFile',
      'commit',
      'listWorkFiles',
      'logPath',
      'resetSandbox',
      'readWorkFile',
      'writeWorkFile',
      'makeWorkDir',
    ];
    for (const method of methods) {
      expect(typeof port[method]).toBe('function');
    }

    // The Expo sandbox/worktree operations work on the sync-built port. Full
    // delegated-primitive behavior is proven by the composition tests and by
    // the integration specs, which now build through this same synchronous path.
    await port.resetSandbox();
    expect(fake.makeDirectoryAsync).toHaveBeenCalled();
    await port.writeWorkFile('a.md', 'x');
    expect(fake.writeAsStringAsync).toHaveBeenCalled();
    fake.readAsStringAsync.mockResolvedValue('content');
    await expect(port.readWorkFile('a.md')).resolves.toBe('content');
    await port.makeWorkDir('nested');
    expect(fake.makeDirectoryAsync).toHaveBeenCalledWith(
      expect.stringContaining('nested'),
      { intermediates: true },
    );
  });

  test('two injected-LegacyFS calls create distinct ports', () => {
    const http: HttpClient = { request: vi.fn() };
    const a = createExpoGitPort({
      ...baseOptions,
      legacyFs: makeReadyFake().legacyFs,
      http,
    });
    const b = createExpoGitPort({
      ...baseOptions,
      legacyFs: makeReadyFake().legacyFs,
      http,
    });
    expect(a).not.toBeInstanceOf(Promise);
    expect(b).not.toBeInstanceOf(Promise);
    expect(a).not.toBe(b);
  });

  test('omitted LegacyFS returns a Promise and lazily loads Expo only on invocation', async () => {
    const fake = makeReadyFake();
    const loadLegacyFs = vi.fn(async () => fake.legacyFs);
    const createHttp = vi.fn((): HttpClient => ({ request: vi.fn() }));

    // Compile-time proof: the omitted-LegacyFS overload returns a Promise.
    const pending: Promise<ExpoGitPort> = createExpoGitPort({
      ...baseOptions,
      defaults: { loadLegacyFs, createHttp },
    });

    // Runtime proof: asynchronous, and the default loader fires on invocation.
    expect(pending).toBeInstanceOf(Promise);
    const port = await pending;
    expect(loadLegacyFs).toHaveBeenCalledTimes(1);
    expect(port).not.toBeInstanceOf(Promise);
    await port.resetSandbox();
    expect(fake.makeDirectoryAsync).toHaveBeenCalled();
  });

  test('providing LegacyFS does not invoke the lazy default loader', () => {
    const fake = makeReadyFake();
    const loadLegacyFs = vi.fn(async () => fake.legacyFs);
    const createHttp = vi.fn((): HttpClient => ({ request: vi.fn() }));

    const port = createExpoGitPort({
      ...baseOptions,
      legacyFs: fake.legacyFs,
      http: { request: vi.fn() },
      defaults: { loadLegacyFs, createHttp },
    });

    expect(port).not.toBeInstanceOf(Promise);
    expect(loadLegacyFs).not.toHaveBeenCalled();
    expect(createHttp).not.toHaveBeenCalled();
  });
});

describe('wide factory options type safety', () => {
  test('wide ExpoGitPortOptions returns an explicit union, never an unsound Promise-only type', () => {
    const fake = makeFakeLegacyFs();
    const options: ExpoGitPortOptions = {
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
      remoteName: 'origin',
      namespace: 'test',
      legacyFs: fake.legacyFs,
      http: { request: vi.fn() },
    };
    const result = createExpoGitPort(options);
    // @ts-expect-error wide options are not statically Promise-only
    const promiseOnly: Promise<ExpoGitPort> = result;
    expect(promiseOnly).toBe(result);
    expect(result).not.toBeInstanceOf(Promise);
  });
});

describe('native sandbox reset regressions', () => {
  test('reset tolerates only verified existing directories and missing deletions', async () => {
    const { composed, fake } = makeComposed();
    fake.makeDirectoryAsync.mockRejectedValue(
      new Error(
        "Directory 'file:///docs/notes' could not be created or already exists",
      ),
    );
    fake.deleteAsync.mockRejectedValue(
      new Error("File 'file:///docs/notes/repo.git' could not be found"),
    );
    fake.getInfoAsync.mockResolvedValue({ exists: true, isDirectory: true });

    await expect(composed.resetSandbox()).resolves.toBeUndefined();
    await expect(composed.resetSandbox()).resolves.toBeUndefined();
  });

  test('reset surfaces an ambiguous mkdir failure when no directory exists', async () => {
    const { composed, fake } = makeComposed();
    fake.makeDirectoryAsync.mockRejectedValue(
      new Error(
        "Directory 'file:///docs/notes' could not be created or already exists",
      ),
    );
    fake.getInfoAsync.mockResolvedValue({ exists: false });
    await expect(composed.resetSandbox()).rejects.toThrow(
      'could not be created or already exists',
    );
  });
});
