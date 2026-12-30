// Plain-Node smoke test against the built ESM: no test runner, no TypeScript.
// Run from the package directory: node scripts/smoke-node.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { expandDiagnosticSecrets as coreExpandDiagnosticSecrets } from '@anthonypena/git-core';

const dist = new URL('../dist/', import.meta.url);
const built = await import(new URL('index.js', dist));

// Root exports exist.
assert.equal(typeof built.createGitPort, 'function', 'createGitPort export');
assert.equal(
  typeof built.createTracedHttp,
  'function',
  'createTracedHttp export',
);
assert.equal(typeof built.toGitError, 'function', 'toGitError export');
assert.equal(
  built.expandDiagnosticSecrets,
  coreExpandDiagnosticSecrets,
  'expandDiagnosticSecrets must re-export the git-core implementation',
);

// Declarations exist and describe the same surface.
const dts = await readFile(new URL('index.d.ts', dist), 'utf8');
for (const name of [
  'createGitPort',
  'createTracedHttp',
  'toGitError',
  'expandDiagnosticSecrets',
  'IsomorphicGitPort',
  'GitFsClient',
  'GitPortFactoryOptions',
  'TracedHttpOptions',
]) {
  assert.ok(dts.includes(name), `dist/index.d.ts must declare ${name}`);
}

// The built ESM imports only the declared runtime dependencies — no Angular,
// Expo, React Native or application-module import anywhere in the output.
const ALLOWED_IMPORTS = new Set([
  '@anthonypena/git-core',
  'buffer',
  'isomorphic-git',
]);
// Quoted module-source patterns, so prose like "export" never false-matches.
const FORBIDDEN_PATTERNS = [
  /["']@angular\//,
  /["']expo/,
  /["']react-native/,
  /["']@inku\//,
  /inku-kami/i,
];
for (const file of ['index.js', 'index.d.ts']) {
  const content = await readFile(new URL(file, dist), 'utf8');
  for (const match of content.matchAll(
    /from\s+["']([^"']+)["']|import\s+["']([^"']+)["']/g,
  )) {
    const source = match[1] ?? match[2];
    assert.ok(
      ALLOWED_IMPORTS.has(source) || source.startsWith('node:'),
      `${file} imports unexpected module: ${source}`,
    );
  }
  for (const pattern of FORBIDDEN_PATTERNS) {
    assert.ok(!pattern.test(content), `${file} must not reference ${pattern}`);
  }
}

// Fake filesystem/HTTP clients compose and run in plain Node.
const enoent = () =>
  Object.assign(new Error('ENOENT: no such file or directory'), {
    code: 'ENOENT',
  });
const fakeFs = {
  promises: {
    readFile: async () => {
      throw enoent();
    },
    writeFile: async () => {},
    unlink: async () => {},
    readdir: async () => [],
    mkdir: async () => {},
    rmdir: async () => {},
    stat: async () => {
      throw enoent();
    },
    lstat: async () => {
      throw enoent();
    },
  },
};
const fakeHttp = {
  request: async (req) => ({
    url: req.url,
    statusCode: 200,
    statusMessage: 'OK',
    headers: {
      'content-type': 'application/x-git-upload-pack-advertisement',
    },
    body: (async function* () {})(),
  }),
};

const entries = [];
const port = built.createGitPort({
  fs: fakeFs,
  http: built.createTracedHttp({
    http: fakeHttp,
    namespace: 'smoke',
    diagnostics: { emit: (entry) => entries.push(entry) },
  }),
  dir: '/tmp/smoke/work',
  gitdir: '/tmp/smoke/repo.git',
  remoteName: 'upstream',
  namespace: 'smoke',
});

// A nullable lookup runs against the fake filesystem in plain Node.
assert.equal(await port.resolveRefOrNull('refs/heads/main'), null);

// Error mapping works in plain Node.
const mapped = built.toGitError(
  Object.assign(new Error('fixture forbidden'), { data: { statusCode: 403 } }),
);
assert.equal(mapped.name, 'GitError');
assert.equal(mapped.kind, 'auth');
assert.equal(mapped.message, 'fixture forbidden');

console.log(
  'smoke ok: root exports/core helper re-export, declarations, plain-Node fake-client composition, no forbidden imports',
);
