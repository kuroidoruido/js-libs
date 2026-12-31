// Plain-Node gate against both built ESM entries: no test runner or TypeScript.
// Run from the package directory with `pnpm run test:node` (which builds first).
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const source = new URL('../src/', import.meta.url);
const ROOT_IMPORTS = new Set(['@anthonypena/git-core']);
const EXPO_IMPORTS = new Set([
  '@anthonypena/git-core',
  '@anthonypena/git-expo/fs',
  '@anthonypena/git-expo/git',
]);
const BUSINESS_PATTERNS = [
  /@angular\//i,
  /react-native/i,
  /@inku\//i,
  /inku-kami/i,
  /\bPAL\b/,
  /pal-config|pal-document/i,
];
const ROOT_RUNTIME_PATTERNS = [
  /expo-file-system/i,
  /@anthonypena\/git-expo/i,
  /react-native/i,
  /@angular\//i,
];
const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bnpm_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[A-Z0-9]{16}\b/,
  /\bBearer\s+[A-Za-z0-9._~-]{16,}/,
  /https?:\/\/[^\s/:@]+:[^\s/@]+@/,
];

function moduleSources(content) {
  return Array.from(
    content.matchAll(
      /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g,
    ),
    (match) => match[1],
  );
}

function assertBusinessFree(content, label) {
  for (const pattern of BUSINESS_PATTERNS) {
    assert.ok(!pattern.test(content), `${label} contains ${pattern}`);
  }
}

function assertRootRuntimeFree(content, label) {
  for (const pattern of ROOT_RUNTIME_PATTERNS) {
    assert.ok(!pattern.test(content), `${label} contains ${pattern}`);
  }
}

function assertNoHighConfidenceSecrets(content, label) {
  for (const pattern of SECRET_PATTERNS) {
    assert.ok(!pattern.test(content), `${label} contains ${pattern}`);
  }
}

async function readResolved(specifier, parent) {
  const url = new URL(specifier, parent);
  const candidates = /\.[^/]+$/.test(url.pathname)
    ? [url]
    : [
        new URL(`${url.href}.ts`, url),
        new URL(`${url.href}.js`, url),
        new URL(`${url.href}.d.ts`, url),
        new URL(`${url.href}/index.ts`, url),
      ];
  for (const candidate of candidates) {
    try {
      return { url: candidate, content: await readFile(candidate, 'utf8') };
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`Cannot resolve ${specifier} from ${parent.href}`);
}

async function assertImportGraph(entry, allowed, label, root = false) {
  const seen = new Set();
  async function visit(url, content) {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    assertBusinessFree(content, label);
    assertNoHighConfidenceSecrets(content, label);
    if (root) assertRootRuntimeFree(content, label);
    for (const specifier of moduleSources(content)) {
      if (specifier.startsWith('.')) {
        const resolved = await readResolved(specifier, url);
        await visit(resolved.url, resolved.content);
      } else {
        assert.ok(
          specifier.startsWith('node:') || allowed.has(specifier),
          `${label} imports forbidden module ${specifier} from ${url.pathname}`,
        );
      }
    }
  }
  await visit(entry, await readFile(entry, 'utf8'));
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      files.push(...(await listFiles(new URL(`${entry.name}/`, directory))));
    } else {
      files.push(new URL(entry.name, directory));
    }
  }
  return files;
}

async function verifyArtifacts() {
  await assertImportGraph(
    new URL('index.ts', source),
    ROOT_IMPORTS,
    'source root',
    true,
  );
  await assertImportGraph(
    new URL('expo.ts', source),
    EXPO_IMPORTS,
    'source Expo',
  );
  await assertImportGraph(
    new URL('index.js', dist),
    ROOT_IMPORTS,
    'built root JS',
    true,
  );
  await assertImportGraph(
    new URL('index.d.ts', dist),
    ROOT_IMPORTS,
    'built root declarations',
    true,
  );
  await assertImportGraph(
    new URL('expo.js', dist),
    EXPO_IMPORTS,
    'built Expo JS',
  );
  await assertImportGraph(
    new URL('expo.d.ts', dist),
    EXPO_IMPORTS,
    'built Expo declarations',
  );

  const rootDeclarations = await readFile(new URL('index.d.ts', dist), 'utf8');
  const expoDeclarations = await readFile(new URL('expo.d.ts', dist), 'utf8');
  for (const name of [
    'ConfigAdapter',
    'MarkdownDocumentAdapter',
    'CanonicalConfigAdapter',
    'CredentialResolver',
    'RepositoryRegistry',
    'GitCoreRepositoryHandle',
    'decodeCanonicalConfig',
    'encodeCanonicalConfig',
  ]) {
    assert.ok(
      rootDeclarations.includes(name),
      `dist/index.d.ts must declare ${name}`,
    );
  }
  assert.ok(!rootDeclarations.includes('createExpoRepositoryRegistry'));
  for (const name of [
    'createExpoRepositoryRegistry',
    'ExpoRepositoryRegistryOptions',
  ]) {
    assert.ok(
      expoDeclarations.includes(name),
      `dist/expo.d.ts must declare ${name}`,
    );
  }

  // Maps are packaged too: scan every dist file, not only the entry points.
  for (const file of await listFiles(dist)) {
    const content = await readFile(file, 'utf8');
    assertBusinessFree(content, `artifact ${file.pathname}`);
    assertNoHighConfidenceSecrets(content, `artifact ${file.pathname}`);
  }
  for (const file of [new URL('../README.md', import.meta.url)]) {
    assertNoHighConfidenceSecrets(
      await readFile(file, 'utf8'),
      `artifact ${file.pathname}`,
    );
  }
}

await verifyArtifacts();
const root = await import(new URL('index.js', dist));

for (const [name, value] of Object.entries({
  ConfigAdapter: root.ConfigAdapter,
  MarkdownDocumentAdapter: root.MarkdownDocumentAdapter,
  CanonicalConfigAdapter: root.CanonicalConfigAdapter,
  CredentialResolver: root.CredentialResolver,
  RepositoryRegistry: root.RepositoryRegistry,
  GitCoreRepositoryHandle: root.GitCoreRepositoryHandle,
  decodeCanonicalConfig: root.decodeCanonicalConfig,
  encodeCanonicalConfig: root.encodeCanonicalConfig,
})) {
  assert.equal(typeof value, 'function', `missing root export: ${name}`);
}

const config = {
  version: 1,
  username: 'fixture-user',
  primaryRepository: 'personal',
  repositories: [
    {
      id: 'personal',
      url: 'https://example.invalid/personal.git',
      username: 'fixture-forge-user',
      credential: 'personal-pat',
    },
  ],
  projects: [
    { repository: 'personal', path: 'books' },
    { repository: 'personal', path: 'notes' },
  ],
  credentials: [
    { id: 'personal-pat', ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET' },
  ],
  preferences: { futureExtension: { preserved: true } },
};
const decoded = root.decodeCanonicalConfig(JSON.stringify(config));
assert.equal(decoded.ok, true);
if (!decoded.ok) throw new Error('Built canonical decode failed');
const encoded = root.encodeCanonicalConfig(decoded.value);
assert.equal(encoded.ok, true);
if (!encoded.ok) throw new Error('Built canonical encode failed');
assert.deepEqual(JSON.parse(encoded.value), config);

const credentials = {
  username: 'fixture-user',
  password: 'FAKE_SMOKE_TOKEN',
};
const resolverCalls = [];
class Resolver extends root.CredentialResolver {
  async resolve(repositoryId, credentialId) {
    resolverCalls.push([repositoryId, credentialId]);
    return { ok: true, value: credentials };
  }
}

const operations = [];
const diagnostics = [];
const git = {
  fetch: async (branch, receivedCredentials, options) => {
    operations.push({
      op: 'fetch',
      branch,
      credentials: receivedCredentials,
      options,
    });
  },
  resolveRef: async () => 'same-oid',
  resolveRefOrNull: async (ref) => {
    operations.push({ op: 'resolveRemote', ref });
    return 'same-oid';
  },
  push: async (branch, receivedCredentials, options) => {
    operations.push({
      op: 'push',
      branch,
      credentials: receivedCredentials,
      options,
    });
  },
  writeRef: async (ref, value, options) => {
    operations.push({ op: 'writeRef', ref, value, options });
  },
};
let factoryCalls = 0;
const registry = new root.RepositoryRegistry({
  config,
  resolver: new Resolver(),
  remoteName: 'upstream',
  branchFor: () => 'trunk',
  factory: ({ repository, remoteName }) => {
    factoryCalls += 1;
    assert.equal(remoteName, 'upstream');
    return new root.GitCoreRepositoryHandle({
      id: repository.id,
      git,
      namespace: 'smoke',
      diagnostics: { emit: (entry) => diagnostics.push(entry) },
    });
  },
});

const books = await registry.getProject('personal', 'books');
const notes = await registry.getProject('personal', 'notes');
assert.equal(books.ok, true);
assert.equal(notes.ok, true);
if (!books.ok || !notes.ok) throw new Error('Built project lookup failed');
assert.equal(books.value.repository, notes.value.repository);
assert.equal(books.value.project.path, 'books');
assert.equal(notes.value.project.path, 'notes');
const missing = await registry.getProject('personal', 'missing');
assert.equal(missing.ok, false);
if (missing.ok) throw new Error('Unknown project unexpectedly resolved');
assert.equal(missing.error.kind, 'not-found');
assert.equal(factoryCalls, 1);

const synced = await registry.sync('personal');
assert.deepEqual(synced, {
  ok: true,
  value: { ok: true, result: 'up-to-date' },
});
assert.equal(factoryCalls, 1);
assert.deepEqual(resolverCalls, [['personal', 'personal-pat']]);
const fetch = operations.find((operation) => operation.op === 'fetch');
const push = operations.find((operation) => operation.op === 'push');
assert.equal(fetch?.branch, 'trunk');
assert.equal(push?.branch, 'trunk');
assert.equal(fetch?.options?.remoteName, 'upstream');
assert.equal(push?.options?.remoteName, 'upstream');
assert.equal(fetch?.credentials, credentials);
assert.equal(push?.credentials, credentials);
assert.ok(
  operations.some(
    (operation) =>
      operation.op === 'resolveRemote' &&
      operation.ref === 'refs/remotes/upstream/trunk',
  ),
);
assert.ok(diagnostics.length > 0);
for (const entry of diagnostics) assert.equal(entry.namespace, 'smoke');
assert.ok(!JSON.stringify(diagnostics).includes(credentials.username));
assert.ok(!JSON.stringify(diagnostics).includes(credentials.password));

// Import Expo only after the built root graph and root workflow have passed.
const expo = await import(new URL('expo.js', dist));
assert.equal(typeof expo.createExpoRepositoryRegistry, 'function');
const repoDirCalls = [];
class ExpoResolver extends root.CredentialResolver {
  async resolve(repositoryId, credentialId) {
    return {
      ok: true,
      value: { username: repositoryId, password: credentialId },
    };
  }
}
const expoRegistry = expo.createExpoRepositoryRegistry({
  config,
  resolver: new ExpoResolver(),
  remoteName: 'upstream',
  branchFor: () => 'trunk',
  namespace: 'smoke',
  documentDirectory: 'file:///fake/documents/',
  repoDirNameFor: (repositoryId) => {
    repoDirCalls.push(repositoryId);
    return `repo-${repositoryId}`;
  },
  // Composition-only fakes: this smoke performs no filesystem/Git operation.
  legacyFs: {},
  http: {},
});
const first = await expoRegistry.getRepository('personal');
const second = await expoRegistry.getRepository('personal');
const resolved = await expoRegistry.resolveCredentials('personal');
assert.equal(first.ok, true);
assert.equal(second.ok, true);
assert.equal(resolved.ok, true);
if (!first.ok || !second.ok || !resolved.ok) {
  throw new Error('Built Expo composition failed');
}
assert.equal(first.value.id, 'personal');
assert.equal(first.value, second.value);
assert.ok(first.value instanceof root.GitCoreRepositoryHandle);
assert.deepEqual(repoDirCalls, ['personal']);

console.log(
  'smoke ok: built root/Expo entries, declarations, import graphs, fake workflows, redaction and secret scans',
);
