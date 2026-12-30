import { describe, expect, test, vi } from 'vitest';
import type {
  DiagnosticEntry,
  DiagnosticObserver,
} from '@anthonypena/git-core';
import type { GitFsClient } from '@anthonypena/git-isomorphic';
import { Buffer } from 'buffer';
import { createPaths } from './paths';
import type { ExpoFileInfo } from './fs-helpers';
import {
  createExpoFsClient,
  type ExpoFsClient,
  type ExpoFsClientOptions,
  type LegacyFileSystem,
} from './fs';

// Fake-LegacyFS tests for the injectable /fs client. The fake Expo API is
// injected directly — no `vi.mock` for Expo and no module-level state.

const DOCUMENT_DIRECTORY = 'file:///data/user/0/com.foo%40bar/files/Documents/';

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
    readDirectoryAsync,
    moveAsync,
    getInfoAsync,
  };
}

async function makeClient(diagnostics?: DiagnosticObserver) {
  const fake = makeFakeLegacyFs();
  fake.readAsStringAsync.mockResolvedValue('');
  fake.writeAsStringAsync.mockResolvedValue(undefined);
  fake.makeDirectoryAsync.mockResolvedValue(undefined);
  fake.deleteAsync.mockResolvedValue(undefined);
  fake.readDirectoryAsync.mockResolvedValue([]);
  fake.moveAsync.mockResolvedValue(undefined);
  fake.getInfoAsync.mockResolvedValue({ exists: false });
  const paths = createPaths({
    documentDirectory: DOCUMENT_DIRECTORY,
    repoDirName: 'notes',
  });
  const client = await createExpoFsClient({
    paths,
    legacyFs: fake.legacyFs,
    namespace: 'test',
    diagnostics,
  });
  return { client, fs: client.promises, paths, fake };
}

function makeDiagnostics() {
  const entries: DiagnosticEntry[] = [];
  const observer: DiagnosticObserver = {
    emit: (entry) => entries.push(entry),
  };
  return { entries, observer };
}

describe('createExpoFsClient read/write round trips', () => {
  test('readFile reads UTF-8 text from the resolved worktree URI', async () => {
    const { fs, paths, fake } = await makeClient();
    fake.readAsStringAsync.mockResolvedValue('# fixture');

    await expect(fs.readFile('2026.md', { encoding: 'utf8' })).resolves.toBe(
      '# fixture',
    );
    expect(fake.readAsStringAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/2026.md`),
      { encoding: 'utf8' },
    );
  });

  test('readFile decodes a base64 response into an explicit Buffer when no encoding is requested', async () => {
    const { fs, paths, fake } = await makeClient();
    fake.readAsStringAsync.mockResolvedValue(
      Buffer.from('ABC').toString('base64'),
    );

    const result = await fs.readFile('2026.md');
    expect(Buffer.isBuffer(result)).toBe(true);
    expect((result as Buffer).toString('utf8')).toBe('ABC');
    expect(fake.readAsStringAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/2026.md`),
      { encoding: 'base64' },
    );
  });

  test('writeFile creates the parent directory first and writes string data as UTF-8', async () => {
    const { fs, paths, fake } = await makeClient();

    await fs.writeFile('nested/2026.md', '# ABC');

    expect(fake.makeDirectoryAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/nested`),
      { intermediates: true },
    );
    expect(fake.writeAsStringAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/nested/2026.md`),
      '# ABC',
      { encoding: 'utf8' },
    );
    expect(fake.makeDirectoryAsync.mock.invocationCallOrder[0]).toBeLessThan(
      fake.writeAsStringAsync.mock.invocationCallOrder[0],
    );
  });

  test('writeFile writes bytes as base64 and tolerates a verified existing parent', async () => {
    const { fs, paths, fake } = await makeClient();
    fake.makeDirectoryAsync.mockRejectedValue(
      new Error('parent already exists'),
    );
    fake.getInfoAsync.mockResolvedValue({ exists: true, isDirectory: true });

    await expect(
      fs.writeFile('2026.md', new Uint8Array([65, 66, 67])),
    ).resolves.toBeUndefined();
    expect(fake.writeAsStringAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/2026.md`),
      'QUJD',
      { encoding: 'base64' },
    );
  });
});

describe('createExpoFsClient directory and deletion operations', () => {
  test('mkdir uses intermediates and readdir returns the Expo entries', async () => {
    const { fs, paths, fake } = await makeClient();
    fake.readDirectoryAsync.mockResolvedValue(['2026.md', 'config.json']);

    await fs.mkdir('nested');
    expect(fake.makeDirectoryAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/nested`),
      { intermediates: true },
    );
    await expect(fs.readdir('.')).resolves.toEqual(['2026.md', 'config.json']);
    expect(fake.readDirectoryAsync).toHaveBeenCalledWith(
      paths.toUri(paths.workDir),
    );
  });

  test('rmdir and unlink delete their resolved paths idempotently', async () => {
    const { fs, paths, fake } = await makeClient();

    await fs.rmdir('nested');
    await fs.unlink('2026.md');

    expect(fake.deleteAsync.mock.calls).toEqual([
      [paths.toUri(`${paths.workDir}/nested`), { idempotent: true }],
      [paths.toUri(`${paths.workDir}/2026.md`), { idempotent: true }],
    ]);
  });

  test('deletion of a missing path stays idempotent (no error surfaces)', async () => {
    const { fs, fake } = await makeClient();
    // Idempotent deletion never rejects for a missing path.
    fake.deleteAsync.mockResolvedValue(undefined);
    await expect(fs.rmdir('missing-dir')).resolves.toBeUndefined();
    await expect(fs.unlink('missing-file')).resolves.toBeUndefined();
  });

  test('rename creates the destination parent and moves between resolved URIs', async () => {
    const { fs, paths, fake } = await makeClient();

    await fs.rename('old.md', 'nested/new.md');

    expect(fake.makeDirectoryAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/nested`),
      { intermediates: true },
    );
    expect(fake.moveAsync).toHaveBeenCalledWith({
      from: paths.toUri(`${paths.workDir}/old.md`),
      to: paths.toUri(`${paths.workDir}/nested/new.md`),
    });
  });
});

describe('createExpoFsClient metadata and unsupported operations', () => {
  test('stat and lstat convert Expo file info into the Node-style stats contract', async () => {
    const { fs, paths, fake } = await makeClient();
    fake.getInfoAsync.mockResolvedValueOnce({
      exists: true,
      isDirectory: false,
      size: 123,
      modificationTime: 1_700_000_000,
    });
    const file = (await fs.stat('2026.md')) as {
      isFile(): boolean;
      isDirectory(): boolean;
      isSymbolicLink(): boolean;
      size: number;
      mode: number;
      mtime: Date;
      mtimeMs: number;
      atimeMs: number;
      ctimeMs: number;
      birthtimeMs: number;
    };

    expect(file.isFile()).toBe(true);
    expect(file.isDirectory()).toBe(false);
    expect(file.isSymbolicLink()).toBe(false);
    expect(file.size).toBe(123);
    expect(file.mode).toBe(0o100644);
    expect(file.mtimeMs).toBe(1_700_000_000_000);
    expect(file.mtime.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(file.atimeMs).toBe(file.mtimeMs);
    expect(file.ctimeMs).toBe(file.mtimeMs);
    expect(file.birthtimeMs).toBe(file.mtimeMs);
    expect(fake.getInfoAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/2026.md`),
    );

    fake.getInfoAsync.mockResolvedValueOnce({
      exists: true,
      isDirectory: true,
    });
    const directory = (await fs.lstat('nested')) as {
      isFile(): boolean;
      isDirectory(): boolean;
      size: number;
      mode: number;
      mtimeMs: number;
    };
    expect(directory.isFile()).toBe(false);
    expect(directory.isDirectory()).toBe(true);
    expect(directory.size).toBe(0);
    expect(directory.mode).toBe(0o40755);
    expect(directory.mtimeMs).toBe(0);
  });

  test('stat and lstat throw ENOENT when Expo reports the path does not exist', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    fake.getInfoAsync.mockResolvedValue({ exists: false });

    await expect(fs.stat('missing.md')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(fs.lstat('missing.md')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    // Missing-file stats are expected probes: no unexpected-failure diagnostic.
    expect(d.entries).toEqual([]);
  });

  test('readlink and symlink report that symlinks are unsupported', async () => {
    const { fs } = await makeClient();
    await expect(fs.readlink('2026.md')).rejects.toThrow(
      'symlinks not supported',
    );
    await expect(fs.symlink('target', 'link')).rejects.toThrow(
      'symlinks not supported',
    );
  });
});

describe('createExpoFsClient invalid-argument probes', () => {
  test('filesystem methods reject invalid path probes cleanly without touching Expo', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    const calls: readonly (() => Promise<unknown>)[] = [
      () => fs.readFile(),
      () => fs.writeFile(undefined, 'x'),
      () => fs.mkdir(undefined),
      () => fs.readdir(undefined),
      () => fs.rmdir(undefined),
      () => fs.unlink(undefined),
      () => fs.rename('valid.md', undefined),
      () => fs.stat(undefined),
      () => fs.lstat(undefined),
    ];

    for (const call of calls)
      await expect(call()).rejects.toMatchObject({
        code: 'ERR_INVALID_ARG_TYPE',
      });
    expect(fake.readAsStringAsync).not.toHaveBeenCalled();
    expect(fake.writeAsStringAsync).not.toHaveBeenCalled();
    expect(fake.makeDirectoryAsync).not.toHaveBeenCalled();
    expect(fake.getInfoAsync).not.toHaveBeenCalled();
    // Invalid-argument probes are expected control flow: no diagnostic.
    expect(d.entries).toEqual([]);
  });
});

describe('createExpoFsClient diagnostics', () => {
  test('a missing-file read maps to ENOENT and stays silent (no diagnostic)', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    fake.readAsStringAsync.mockRejectedValue(
      new Error('FileNotFoundException: missing fixture'),
    );

    await expect(
      fs.readFile('missing.md', { encoding: 'utf8' }),
    ).rejects.toMatchObject({
      code: 'ENOENT',
      message: expect.stringContaining('missing.md'),
    });
    expect(d.entries).toEqual([]);
  });

  test('an unexpected filesystem failure emits one git.fs diagnostic and rethrows', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    const failure = new Error('fixture permission failure');
    fake.readDirectoryAsync.mockRejectedValue(failure);

    await expect(fs.readdir('books')).rejects.toBe(failure);
    expect(d.entries).toHaveLength(1);
    expect(d.entries[0]).toMatchObject({
      level: 'error',
      namespace: 'test',
      scope: 'git.fs',
    });
    expect(d.entries[0]?.details).toMatchObject({
      op: 'readdir',
      path: 'books',
    });
  });

  test('serialized diagnostics never contain a credential value', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    const failure = Object.assign(new Error('fixture permission failure'), {
      password: 'FAKE_TOKEN_NOT_A_SECRET',
      token: 'FAKE_TOKEN_NOT_A_SECRET',
      authorization: 'Bearer FAKE_TOKEN_NOT_A_SECRET',
    });
    fake.readDirectoryAsync.mockRejectedValue(failure);

    await expect(fs.readdir('books')).rejects.toBe(failure);
    expect(d.entries).toHaveLength(1);
    const serialized = JSON.stringify(d.entries);
    expect(serialized).not.toContain('FAKE_TOKEN_NOT_A_SECRET');
  });
});

describe('createExpoFsClient structural compatibility', () => {
  test('the client satisfies the git-isomorphic GitFsClient contract without `as never`', async () => {
    const { client } = await makeClient();
    // Compile-time proof: assignability to the git-isomorphic filesystem
    // contract. If this stops compiling, the structural seam has broken.
    const structural: GitFsClient = client;
    expect(structural).toBe(client);
    expect(typeof structural.promises.readFile).toBe('function');
    expect(typeof structural.promises.writeFile).toBe('function');
    expect(typeof structural.promises.stat).toBe('function');
    expect(typeof structural.promises.lstat).toBe('function');
  });

  test('no singleton is exported: each call returns a fresh client', async () => {
    const a = await makeClient();
    const b = await makeClient();
    expect(a.client).not.toBe(b.client);
    expect(a.fs).not.toBe(b.fs);
  });
});

describe('createExpoFsClient overload contract', () => {
  function makePaths() {
    return createPaths({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
    });
  }

  function makeReadyFake() {
    const fake = makeFakeLegacyFs();
    fake.readAsStringAsync.mockResolvedValue('');
    fake.writeAsStringAsync.mockResolvedValue(undefined);
    fake.makeDirectoryAsync.mockResolvedValue(undefined);
    fake.deleteAsync.mockResolvedValue(undefined);
    fake.readDirectoryAsync.mockResolvedValue([]);
    fake.moveAsync.mockResolvedValue(undefined);
    fake.getInfoAsync.mockResolvedValue({ exists: false });
    return fake;
  }

  test('injected LegacyFS returns a direct ExpoFsClient synchronously (not a Promise)', async () => {
    const fake = makeReadyFake();
    const paths = makePaths();

    // Compile-time proof: the required-LegacyFS overload returns ExpoFsClient
    // directly. If it returned a Promise (or a Promise union), this assignment
    // would not compile.
    const client: ExpoFsClient = createExpoFsClient({
      paths,
      legacyFs: fake.legacyFs,
      namespace: 'test',
    });

    // Runtime proof: a direct object, not a Promise.
    expect(client).not.toBeInstanceOf(Promise);

    // Every filesystem method is present and works on the sync-built client.
    const methods = [
      'readFile',
      'writeFile',
      'mkdir',
      'readdir',
      'rmdir',
      'unlink',
      'rename',
      'stat',
      'lstat',
      'readlink',
      'symlink',
    ] as const;
    for (const method of methods) {
      expect(typeof client.promises[method]).toBe('function');
    }
    fake.readAsStringAsync.mockResolvedValue('# sync');
    await expect(
      client.promises.readFile('a.md', { encoding: 'utf8' }),
    ).resolves.toBe('# sync');
    await client.promises.writeFile('b.md', 'x');
    await client.promises.mkdir('dir');
    await expect(client.promises.readdir('.')).resolves.toEqual([]);
    await client.promises.rmdir('dir');
    await client.promises.unlink('b.md');
    await client.promises.rename('b.md', 'c.md');
    await expect(client.promises.stat('missing')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(client.promises.lstat('missing')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(client.promises.readlink('x')).rejects.toThrow(
      'symlinks not supported',
    );
    await expect(client.promises.symlink('a', 'b')).rejects.toThrow(
      'symlinks not supported',
    );
  });

  test('two injected-LegacyFS calls create distinct clients', () => {
    const fake = makeReadyFake();
    const paths = makePaths();
    const a = createExpoFsClient({
      paths,
      legacyFs: fake.legacyFs,
      namespace: 'test',
    });
    const b = createExpoFsClient({
      paths,
      legacyFs: fake.legacyFs,
      namespace: 'test',
    });
    expect(a).not.toBeInstanceOf(Promise);
    expect(b).not.toBeInstanceOf(Promise);
    expect(a).not.toBe(b);
    expect(a.promises).not.toBe(b.promises);
  });

  test('omitted LegacyFS returns a Promise and lazily loads Expo only on invocation', async () => {
    const fake = makeReadyFake();
    const paths = makePaths();
    const loadLegacyFs = vi.fn(async () => fake.legacyFs);

    // Compile-time proof: the omitted-LegacyFS overload returns a Promise.
    const pending: Promise<ExpoFsClient> = createExpoFsClient({
      paths,
      namespace: 'test',
      defaults: { loadLegacyFs },
    });

    // Runtime proof: asynchronous, and the default loader fires on invocation.
    expect(pending).toBeInstanceOf(Promise);
    const client = await pending;
    expect(loadLegacyFs).toHaveBeenCalledTimes(1);
    expect(client).not.toBeInstanceOf(Promise);
    expect(typeof client.promises.readFile).toBe('function');
  });

  test('providing LegacyFS does not invoke the lazy default loader', () => {
    const fake = makeReadyFake();
    const paths = makePaths();
    const loadLegacyFs = vi.fn(async () => fake.legacyFs);

    const client = createExpoFsClient({
      paths,
      legacyFs: fake.legacyFs,
      namespace: 'test',
      defaults: { loadLegacyFs },
    });

    expect(client).not.toBeInstanceOf(Promise);
    expect(loadLegacyFs).not.toHaveBeenCalled();
  });
});

describe('filesystem verification regressions', () => {
  test('readFile accepts the Node string encoding form', async () => {
    const { fs, fake } = await makeClient();
    fake.readAsStringAsync.mockResolvedValue('# fixture');
    await expect(fs.readFile('2026.md', 'utf8')).resolves.toBe('# fixture');
    expect(fake.readAsStringAsync).toHaveBeenCalledWith(expect.any(String), {
      encoding: 'utf8',
    });
  });

  test('writeFile surfaces parent permission failures instead of swallowing them', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    fake.makeDirectoryAsync.mockRejectedValue(
      Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }),
    );
    await expect(fs.writeFile('nested/x', 'x')).rejects.toMatchObject({
      code: 'EACCES',
    });
    expect(fake.writeAsStringAsync).not.toHaveBeenCalled();
    expect(d.entries).toHaveLength(1);
  });

  test('rename surfaces parent permission failures instead of moving', async () => {
    const { fs, fake } = await makeClient();
    fake.makeDirectoryAsync.mockRejectedValue(
      Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }),
    );
    await expect(fs.rename('old', 'nested/new')).rejects.toMatchObject({
      code: 'EACCES',
    });
    expect(fake.moveAsync).not.toHaveBeenCalled();
  });

  test('rejected missing-file metadata and mkdir errors normalize to ENOENT silently', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    const missing = () =>
      Promise.reject(new Error('FileNotFoundException: missing fixture'));
    fake.getInfoAsync.mockImplementation(missing);
    fake.makeDirectoryAsync.mockImplementation(missing);
    await expect(fs.stat('missing')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.lstat('missing')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.mkdir('missing')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(d.entries).toEqual([]);
  });

  test('idempotent deletion also tolerates a rejected ENOENT', async () => {
    const d = makeDiagnostics();
    const { fs, fake } = await makeClient(d.observer);
    fake.deleteAsync.mockRejectedValue(
      Object.assign(new Error('ENOENT: missing'), { code: 'ENOENT' }),
    );
    await expect(fs.rmdir('missing')).resolves.toBeUndefined();
    await expect(fs.unlink('missing')).resolves.toBeUndefined();
    expect(d.entries).toEqual([]);
  });

  test('scoped diagnostics redact credentials from messages and paths', async () => {
    const d = makeDiagnostics();
    const { client, fake } = await makeClient(d.observer);
    const token = 'FAKE_TOKEN_NOT_A_SECRET';
    const scoped = client.withDiagnosticSecrets([token]);
    fake.readDirectoryAsync.mockRejectedValue(
      new Error(`authentication failed: ${token}`),
    );
    await expect(scoped.promises.readdir(`${token}/books`)).rejects.toThrow();
    expect(JSON.stringify(d.entries)).not.toContain(token);
    expect(JSON.stringify(d.entries)).toContain('[redacted]');
  });
});

describe('wide factory options type safety', () => {
  test('wide ExpoFsClientOptions returns an explicit union, never an unsound Promise-only type', async () => {
    const fake = makeFakeLegacyFs();
    fake.readAsStringAsync.mockResolvedValue('content');
    const options: ExpoFsClientOptions = {
      paths: createPaths({
        documentDirectory: DOCUMENT_DIRECTORY,
        repoDirName: 'notes',
      }),
      legacyFs: fake.legacyFs,
      namespace: 'test',
    };
    const result = createExpoFsClient(options);
    // @ts-expect-error wide options are not statically Promise-only
    const promiseOnly: Promise<ExpoFsClient> = result;
    expect(promiseOnly).toBe(result);
    expect(result).not.toBeInstanceOf(Promise);
    await expect(
      (await result).promises.readFile('x', { encoding: 'utf8' }),
    ).resolves.toBe('content');
  });
});

describe('native Expo verification regressions', () => {
  test('writeFile honors a base64 string encoding option', async () => {
    const { fs, paths, fake } = await makeClient();
    await fs.writeFile('x', 'QUJD', 'base64');
    expect(fake.writeAsStringAsync).toHaveBeenCalledWith(
      paths.toUri(`${paths.workDir}/x`),
      'QUJD',
      { encoding: 'base64' },
    );
  });

  test('ambiguous native mkdir failures are not swallowed without a verified directory', async () => {
    const { fs, fake } = await makeClient();
    fake.makeDirectoryAsync.mockRejectedValue(
      new Error(
        "Directory 'file:///docs/notes/work' could not be created or already exists",
      ),
    );
    fake.getInfoAsync.mockResolvedValue({ exists: false });

    await expect(fs.writeFile('x', 'x')).rejects.toThrow(
      'could not be created or already exists',
    );
    await expect(fs.rename('old', 'nested/new')).rejects.toThrow(
      'could not be created or already exists',
    );
    expect(fake.writeAsStringAsync).not.toHaveBeenCalled();
    expect(fake.moveAsync).not.toHaveBeenCalled();
  });

  test('scoped diagnostics redact canonical and URI-encoded native credentials', async () => {
    const token = 'a@b +%ü';
    const representations = [
      token,
      encodeURIComponent(token),
      encodeURI(token),
    ];
    for (const representation of representations) {
      const d = makeDiagnostics();
      const { client, fake } = await makeClient(d.observer);
      const scoped = client.withDiagnosticSecrets([token]);
      fake.makeDirectoryAsync.mockRejectedValue(
        new Error(
          `Directory 'file:///docs/${representation}' could not be created or already exists`,
        ),
      );
      fake.getInfoAsync.mockResolvedValue({ exists: false });

      await expect(scoped.promises.writeFile('x', 'x')).rejects.toThrow();
      expect(d.entries).toHaveLength(1);
      const serialized = JSON.stringify(d.entries);
      expect(serialized).not.toContain(token);
      expect(serialized).not.toContain(encodeURIComponent(token));
      expect(serialized).not.toContain(encodeURI(token));
    }
  });
});
