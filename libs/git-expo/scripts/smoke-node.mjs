// Plain-Node gate against the built package exports: no test runner, no
// TypeScript, no Expo mocks and no machine-specific paths. test:node builds first.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFile, readdir } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const root = await import('@anthonypena/git-expo');
const fsEntry = await import('@anthonypena/git-expo/fs');
const gitEntry = await import('@anthonypena/git-expo/git');

for (const [name, value] of Object.entries({
  createPaths: root.createPaths,
  decodeUriPath: root.decodeUriPath,
  parentDir: root.parentDir,
  toFsError: root.toFsError,
  toStats: root.toStats,
  createExpoFsClient: fsEntry.createExpoFsClient,
  ensureExpoDirectory: fsEntry.ensureExpoDirectory,
  deleteExpoIdempotent: fsEntry.deleteExpoIdempotent,
  createExpoGitPort: gitEntry.createExpoGitPort,
  composeExpoGitPort: gitEntry.composeExpoGitPort,
})) {
  assert.equal(typeof value, 'function', `missing function export: ${name}`);
}

const declarationSurface = {
  'index.d.ts': [
    'createPaths',
    'decodeUriPath',
    'parentDir',
    'toFsError',
    'toStats',
    'ExpoPaths',
    'PathFactoryOptions',
  ],
  'fs.d.ts': [
    'createExpoFsClient',
    'ExpoFsClient',
    'ExpoFsClientOptionsWithLegacyFs',
    'ExpoFsClientOptionsWithoutLegacyFs',
    'LegacyFileSystem',
    'withDiagnosticSecrets',
  ],
  'git.d.ts': [
    'createExpoGitPort',
    'composeExpoGitPort',
    'ExpoGitPort',
    'ExpoGitPortOptionsWithLegacyFs',
    'ExpoGitPortOptionsWithoutLegacyFs',
    'resetSandbox',
    'readWorkFile',
  ],
};
for (const [file, names] of Object.entries(declarationSurface)) {
  const declaration = await readFile(new URL(file, dist), 'utf8');
  for (const name of names) {
    assert.ok(declaration.includes(name), `${file} must declare ${name}`);
  }
}

function moduleSources(content) {
  return Array.from(
    content.matchAll(
      /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g,
    ),
    (match) => match[1],
  );
}

// Inspect every built JS/declaration file, including shared chunks. Only the
// declared runtime/peer boundaries and relative chunks are allowed.
const allowedExternalImports = new Set([
  '@anthonypena/git-core',
  '@anthonypena/git-isomorphic',
  'buffer',
  'expo-file-system/legacy',
  'isomorphic-git',
  'isomorphic-git/http/web',
]);
const distFiles = (await readdir(dist)).filter(
  (file) => file.endsWith('.js') || file.endsWith('.d.ts'),
);
for (const file of distFiles) {
  const content = await readFile(new URL(file, dist), 'utf8');
  for (const source of moduleSources(content)) {
    assert.ok(
      source.startsWith('.') || allowedExternalImports.has(source),
      `${file} imports forbidden module: ${source}`,
    );
  }
}

// The root runtime and declaration graphs must remain relative/pure: neither
// Expo nor React Native nor either Git implementation may leak into them.
async function assertPureRootGraph(url, seen = new Set()) {
  if (seen.has(url.href)) return;
  seen.add(url.href);
  assert.ok(url.href.startsWith(dist.href), 'root chunk escapes dist');
  const content = await readFile(url, 'utf8');
  for (const source of moduleSources(content)) {
    assert.ok(
      source.startsWith('./') || source.startsWith('../'),
      `pure root imports external module: ${source}`,
    );
    await assertPureRootGraph(new URL(source, url), seen);
  }
}
await assertPureRootGraph(new URL('index.js', dist));
await assertPureRootGraph(new URL('index.d.ts', dist));

// Pure helpers and URI boundary regressions run against the built root.
assert.equal(root.decodeUriPath('file:///docs/%2540/%2525'), '/docs/@/%');
assert.equal(root.decodeUriPath('file:///docs/%E0%A4%A'), '/docs/%E0%A4%A');
assert.equal(root.parentDir('/docs/notes/work/a.md'), '/docs/notes/work');
const encodedPaths = root.createPaths({
  documentDirectory: 'file:///docs/%2540/',
  repoDirName: 'notes @%',
});
assert.equal(encodedPaths.documentPath, '/docs/@/');
assert.equal(encodedPaths.repoDir, '/docs/@/notes @%');
assert.equal(
  encodedPaths.toUri(encodedPaths.workDir),
  'file:///docs/%2540/notes%20%40%25/work',
);
assert.equal(
  encodedPaths.toUri('file:///already%20encoded'),
  'file:///already%20encoded',
);
assert.equal(encodedPaths.resolvePath('.'), encodedPaths.workDir);
assert.equal(encodedPaths.resolvePath('/absolute/'), '/absolute');
const fallbackPaths = root.createPaths({
  documentDirectory: '',
  repoDirName: 'notes @%',
});
assert.equal(
  fallbackPaths.toUri(fallbackPaths.gitDir),
  'file:///notes%20%40%25/repo.git',
);
assert.equal(
  fallbackPaths.toUri('relative path/é.md'),
  'file:///relative%20path/%C3%A9.md',
);
const unrelated = new Error('EACCES: fixture failure');
assert.equal(root.toFsError(unrelated, '/fixture'), unrelated);
assert.equal(
  root.toFsError(new Error('FileNotFoundException'), '/fixture').code,
  'ENOENT',
);
const fileStats = root.toStats({
  exists: true,
  isDirectory: false,
  size: 3,
  modificationTime: 2,
});
assert.equal(fileStats.mode, 0o100644);
assert.equal(fileStats.mtimeMs, 2000);
assert.equal(fileStats.isFile(), true);
assert.equal(root.toStats({ exists: true, isDirectory: true }).mode, 0o40755);

function makeFakeLegacyFs() {
  const files = new Map();
  const directories = new Set();
  let nextReadError;
  const legacyFs = {
    async readAsStringAsync(uri, options) {
      if (nextReadError) {
        const error = nextReadError;
        nextReadError = undefined;
        throw error;
      }
      const record = files.get(uri);
      if (!record) throw new Error(`FileNotFoundException: ${uri}`);
      const encoding = options?.encoding ?? 'utf8';
      if (encoding === record.encoding) return record.contents;
      if (encoding === 'base64') {
        return Buffer.from(record.contents, 'utf8').toString('base64');
      }
      return Buffer.from(record.contents, 'base64').toString('utf8');
    },
    async writeAsStringAsync(uri, contents, options) {
      files.set(uri, {
        contents,
        encoding: options?.encoding ?? 'utf8',
      });
    },
    async makeDirectoryAsync(uri) {
      directories.add(uri);
    },
    async deleteAsync(uri) {
      files.delete(uri);
      directories.delete(uri);
    },
    async readDirectoryAsync(uri) {
      return Array.from(files.keys())
        .filter((key) => key.startsWith(`${uri}/`))
        .map((key) => key.slice(uri.length + 1));
    },
    async moveAsync({ from, to }) {
      const record = files.get(from);
      if (record) {
        files.set(to, record);
        files.delete(from);
      }
    },
    async getInfoAsync(uri) {
      const record = files.get(uri);
      if (record) {
        return {
          exists: true,
          isDirectory: false,
          size: record.contents.length,
          modificationTime: 1,
        };
      }
      if (directories.has(uri)) {
        return {
          exists: true,
          isDirectory: true,
          size: 0,
          modificationTime: 1,
        };
      }
      return { exists: false };
    },
  };
  return {
    legacyFs,
    files,
    directories,
    failNextRead(error) {
      nextReadError = error;
    },
  };
}

// Injected LegacyFS returns synchronously; omitted LegacyFS uses the explicit
// lazy-default override and returns a Promise. Scoped diagnostics redact both
// fake credentials without changing the base client into credential storage.
async function verifyFsFactories() {
  const paths = root.createPaths({
    documentDirectory: 'file:///docs/',
    repoDirName: 'notes',
  });
  const fake = makeFakeLegacyFs();
  const entries = [];
  const client = fsEntry.createExpoFsClient({
    paths,
    legacyFs: fake.legacyFs,
    namespace: 'smoke',
    diagnostics: { emit: (entry) => entries.push(entry) },
  });
  assert.equal(client instanceof Promise, false);
  assert.equal(typeof client.promises.readFile, 'function');
  await client.promises.writeFile('hello.md', '# Hi');
  assert.equal(await client.promises.readFile('hello.md', 'utf8'), '# Hi');

  const pending = fsEntry.createExpoFsClient({
    paths,
    namespace: 'smoke',
    defaults: { loadLegacyFs: async () => fake.legacyFs },
  });
  assert.ok(pending instanceof Promise);
  const asyncClient = await pending;
  assert.equal(typeof asyncClient.promises.readFile, 'function');

  const username = 'fixture-user';
  const token = 'FAKE_EXPO_SMOKE_TOKEN';
  const scoped = client.withDiagnosticSecrets([username, token]);
  assert.notEqual(scoped, client);
  assert.notEqual(scoped.promises, client.promises);
  fake.failNextRead(
    Object.assign(new Error(`EACCES: ${username} ${token}`), {
      code: 'EACCES',
    }),
  );
  await assert.rejects(
    scoped.promises.readFile(`${token}.md`, { encoding: 'utf8' }),
    { code: 'EACCES' },
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].scope, 'git.fs');
  assert.equal(entries[0].details.op, 'readFile');
  const serialized = JSON.stringify(entries);
  assert.ok(!serialized.includes(username), 'username leaked in diagnostic');
  assert.ok(!serialized.includes(token), 'token leaked in diagnostic');
}

// The composed port uses the real git-isomorphic implementation with fake
// LegacyFS/HTTP. It proves sandbox/worktree behavior and a real Smart HTTP
// ref-advertisement delegation without network or Expo runtime.
async function verifyGitFactory() {
  const oid = '0123456789abcdef0123456789abcdef01234567';
  const pktLine = (payload) =>
    (payload.length + 4).toString(16).padStart(4, '0') + payload;
  const advertisement =
    pktLine('# service=git-upload-pack\n') +
    '0000' +
    pktLine(`${oid} HEAD\0multi_ack symref=HEAD:refs/heads/main\n`) +
    pktLine(`${oid} refs/heads/main\n`) +
    '0000';
  let httpRequests = 0;
  const fakeHttp = {
    request: async (request) => {
      httpRequests += 1;
      return {
        url: request.url,
        statusCode: 200,
        statusMessage: 'OK',
        headers: {
          'content-type': 'application/x-git-upload-pack-advertisement',
        },
        body: (async function* () {
          yield new TextEncoder().encode(advertisement);
        })(),
      };
    },
  };
  const fake = makeFakeLegacyFs();
  const options = {
    documentDirectory: 'file:///docs/',
    repoDirName: 'notes',
    remoteName: 'origin',
    namespace: 'smoke',
    legacyFs: fake.legacyFs,
    http: fakeHttp,
  };
  const port = gitEntry.createExpoGitPort(options);
  assert.equal(port instanceof Promise, false);
  for (const method of [
    'resetSandbox',
    'readWorkFile',
    'writeWorkFile',
    'makeWorkDir',
    'listServerRefs',
    'resolveRefOrNull',
    'fetch',
    'push',
    'commit',
  ]) {
    assert.equal(typeof port[method], 'function', `missing port ${method}`);
  }
  const other = gitEntry.createExpoGitPort(options);
  assert.notEqual(port, other, 'factory must not return a singleton');

  const paths = root.createPaths(options);
  await port.resetSandbox();
  for (const path of [paths.repoDir, paths.gitDir, paths.workDir]) {
    assert.ok(fake.directories.has(paths.toUri(path)));
  }
  await port.makeWorkDir('nested');
  assert.ok(fake.directories.has(paths.toUri(`${paths.workDir}/nested`)));
  await port.writeWorkFile('a.md', 'x');
  assert.equal(await port.readWorkFile('a.md'), 'x');
  assert.equal(await port.readWorkFile('missing.md'), null);
  assert.equal(await port.resolveRefOrNull('refs/heads/main'), null);
  assert.equal(httpRequests, 0, 'local operations must not use HTTP');

  assert.deepEqual(
    await port.listServerRefs('https://example.invalid/notes.git', {
      username: 'fixture-user',
      password: 'FAKE_EXPO_SMOKE_TOKEN',
    }),
    [
      { ref: 'HEAD', oid },
      { ref: 'refs/heads/main', oid },
    ],
  );
  assert.equal(httpRequests, 1);

  const pending = gitEntry.createExpoGitPort({
    documentDirectory: 'file:///docs/',
    repoDirName: 'notes',
    remoteName: 'origin',
    namespace: 'smoke',
    defaults: {
      loadLegacyFs: async () => fake.legacyFs,
      createHttp: () => fakeHttp,
    },
  });
  assert.ok(pending instanceof Promise);
  const asyncPort = await pending;
  assert.equal(typeof asyncPort.resetSandbox, 'function');
  assert.notEqual(asyncPort, port);
}

await verifyFsFactories();
await verifyGitFactory();
console.log(
  'smoke ok: built exports/declarations, pure root, URI fallbacks, sync/async factories, scoped fs and composed port',
);
