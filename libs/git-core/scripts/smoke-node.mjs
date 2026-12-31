// Plain-Node gate against the built ESM: no test runner and no TypeScript.
// Run from the package directory with `pnpm run test:node` (which builds first).
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { URLSearchParams } from 'node:url';

const built = await import('@anthonypena/git-core');
const {
  DEFAULT_COMMIT_DELAY_MS,
  DEFAULT_PUSH_DELAY_MS,
  GitError,
  GitPort,
  WriteScheduler,
  asPullError,
  asPushError,
  cloneRepository,
  commitAndSync,
  commitChanges,
  emitDiagnostic,
  expandDiagnosticSecrets,
  pullRebase,
  push,
  redactDiagnosticText,
  syncRepository,
} = built;

async function verifyBuiltSurface() {
  for (const [name, value] of Object.entries({
    GitPort,
    GitError,
    WriteScheduler,
    asPullError,
    asPushError,
    cloneRepository,
    commitChanges,
    commitAndSync,
    emitDiagnostic,
    expandDiagnosticSecrets,
    pullRebase,
    push,
    redactDiagnosticText,
    syncRepository,
  })) {
    assert.equal(typeof value, 'function', `missing function export: ${name}`);
  }
  assert.equal(DEFAULT_COMMIT_DELAY_MS, 20_000);
  assert.equal(DEFAULT_PUSH_DELAY_MS, 60_000);

  const dist = new URL('../dist/', import.meta.url);
  const dts = await readFile(new URL('index.d.ts', dist), 'utf8');
  for (const name of [
    'GitPort',
    'GitError',
    'WriteScheduler',
    'DiagnosticEntry',
    'expandDiagnosticSecrets',
    'redactDiagnosticText',
    'cloneRepository',
    'syncRepository',
  ]) {
    assert.ok(dts.includes(name), `dist/index.d.ts must declare ${name}`);
  }

  // Core declares no runtime dependencies. Only explicit Node builtins are
  // acceptable in the built artifact; application/transport runtimes are not.
  for (const file of ['index.js', 'index.d.ts']) {
    const content = await readFile(new URL(file, dist), 'utf8');
    for (const match of content.matchAll(
      /from\s+["']([^"']+)["']|import\s+["']([^"']+)["']/g,
    )) {
      const source = match[1] ?? match[2];
      assert.ok(
        source.startsWith('node:'),
        `${file} imports unexpected runtime module: ${source}`,
      );
    }
  }
}

const BASE_OPTIONS = {
  branch: 'main',
  credentials: { username: 'fixture', password: 'FAKE_SMOKE_TOKEN' },
  remoteName: 'origin',
  namespace: 'smoke',
};

function makePort(pushImpl) {
  const port = Object.create(GitPort.prototype);
  const counts = { fetches: 0, pushes: 0 };
  Object.assign(port, {
    currentBranch: async () => 'main',
    fetch: async () => {
      counts.fetches += 1;
    },
    resolveRef: async () => 'abc',
    resolveRefOrNull: async () => 'abc',
    writeRef: async () => {},
    push: async () => {
      counts.pushes += 1;
      return pushImpl(counts.pushes);
    },
  });
  return { port, counts };
}

function remoteAdvanceRejection() {
  const rejection = new Error(
    'Push rejected because it was not a simple fast-forward. Use "force: true" to override.',
  );
  rejection.name = 'PushRejectedError';
  rejection.data = { reason: 'not-fast-forward' };
  return rejection;
}

async function verifySyncWorkflows() {
  {
    const { port, counts } = makePort((pushes) => {
      if (pushes === 1) throw remoteAdvanceRejection();
      return undefined;
    });
    const outcome = await syncRepository(port, BASE_OPTIONS);
    assert.deepEqual(outcome, { ok: true, result: 'up-to-date' });
    assert.equal(counts.pushes, 2);
    assert.equal(counts.fetches, 2);
  }

  {
    const { port, counts } = makePort(() => {
      throw new GitError('network', 'offline');
    });
    const outcome = await syncRepository(port, BASE_OPTIONS);
    assert.deepEqual(outcome, { ok: false, error: 'network' });
    assert.equal(counts.pushes, 1);
    assert.equal(counts.fetches, 1);
  }

  {
    const { port, counts } = makePort(() => {
      throw new Error('push rejected: non-fast-forward');
    });
    const outcome = await syncRepository(port, BASE_OPTIONS);
    assert.deepEqual(outcome, { ok: false, error: 'conflict' });
    assert.equal(counts.pushes, 2);
    assert.equal(counts.fetches, 2);
  }

  {
    const token = 'FAKE_SMOKE_TOKEN';
    const entries = [];
    const { port } = makePort(() => {
      throw new Error(`push failed ${token}`);
    });
    const outcome = await syncRepository(port, {
      ...BASE_OPTIONS,
      credentials: { username: 'fixture', password: token },
      diagnostics: { emit: (entry) => entries.push(entry) },
    });
    assert.deepEqual(outcome, { ok: false, error: 'network' });
    assert.ok(entries.length > 0);
    assertEntryForms(entries, allForms(['fixture', token]), 'sync redaction');
  }
}

async function runClone(credentials, namespace = 'built-smoke') {
  const entries = [];
  let received;
  const remoteUrl = `https://${encodeURIComponent(credentials.username)}:${encodeURIComponent(credentials.password)}@example.invalid/repo.git`;
  const port = Object.create(GitPort.prototype);
  port.listServerRefs = async (url, creds) => {
    received = { url, creds };
    throw new GitError('network', `fatal ${url}`);
  };
  const outcome = await cloneRepository(port, {
    remoteUrl,
    credentials,
    remoteName: 'origin',
    namespace,
    resetRepository: async () => {},
    diagnostics: { emit: (entry) => entries.push(entry) },
  });
  return { entries, received, outcome, remoteUrl };
}

async function verifyBuiltCloneRedaction() {
  const normalCredentials = {
    username: 'built-user+ü@example',
    password: 'päss🔐-long-secret',
  };
  const normal = await runClone(normalCredentials);
  const normalForms = allForms([
    normalCredentials.username,
    normalCredentials.password,
  ]);
  assert.deepEqual(normal.outcome, {
    ok: false,
    error: 'network',
    detail: undefined,
  });
  assert.equal(normal.received.url, normal.remoteUrl);
  assert.equal(normal.received.creds, normalCredentials);
  assert.equal(normal.entries[0].details.repoUsername, '[redacted]');
  assert.equal(
    normal.entries[0].details.url,
    'https://[redacted]:[redacted]@example.invalid/repo.git',
  );
  assertEntryForms(normal.entries, normalForms, 'normal clone');

  const collisionCredentials = { username: 'red', password: 'acted' };
  const collision = await runClone(collisionCredentials);
  const collisionForms = allForms([
    collisionCredentials.username,
    collisionCredentials.password,
  ]);
  assert.deepEqual(collision.outcome, {
    ok: false,
    error: 'network',
    detail: undefined,
  });
  assert.equal(collision.received.url, collision.remoteUrl);
  assert.equal(collision.received.creds, collisionCredentials);
  assert.equal(collision.entries[0].details.repoUsername, '');
  assert.equal(
    collision.entries[0].details.url,
    'https://:@example.invalid/repo.git',
  );
  assert.equal(
    collision.entries.at(-1).error.message,
    'fatal https://:@example.invalid/repo.git',
  );
  assertEntryForms(collision.entries, collisionForms, 'collision clone');

  const metadataCredentials = { username: 'clone', password: 'acted' };
  const metadata = await runClone(metadataCredentials, 'acted');
  assert.equal(metadata.entries[0].scope, 'git.');
  assert.equal(metadata.entries[0].namespace, '');
  assertEntryForms(
    metadata.entries,
    allForms([metadataCredentials.username, metadataCredentials.password]),
    'static metadata collision',
  );
}

function emitValue(text, secrets) {
  const entries = [];
  emitDiagnostic(
    {
      namespace: 'smoke',
      diagnostics: { emit: (entry) => entries.push(entry) },
    },
    {
      level: 'error',
      scope: 'git.clone',
      message: text,
      details: { value: text },
    },
    secrets,
  );
  assert.equal(entries.length, 1);
  return entries[0];
}

function assertValueForms(entry, forms, context) {
  assertEntryForms([entry], forms, context);
}

function lowerPercents(value) {
  return value.replace(/%[0-9A-F]{2}/g, (match) => match.toLowerCase());
}

function collectDiagnosticValues(value, values = [], seen = new WeakSet()) {
  if (typeof value === 'string') {
    values.push(value);
    return values;
  }
  // Bigint is stringified by the sanitizer, so it is a real string vector
  // and must be inspected. Plain numbers and booleans keep their type and
  // are deliberately NOT inspected: the contract documents them as an
  // accepted residual limit, and asserting on them would fail the gate with
  // no possible library-side fix.
  if (typeof value === 'bigint') {
    values.push(String(value));
    return values;
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return values;
  seen.add(value);
  for (const nested of Object.values(value)) {
    collectDiagnosticValues(nested, values, seen);
  }
  return values;
}

function assertEntryForms(entries, forms, context) {
  for (const entry of entries) {
    // Fixed level and object keys are schema metadata excluded by contract.
    // Scope and namespace are free-text values and must be inspected.
    const values = [
      ...collectDiagnosticValues(entry.scope),
      ...collectDiagnosticValues(entry.namespace),
      ...collectDiagnosticValues(entry.message),
      ...collectDiagnosticValues(entry.error),
      ...collectDiagnosticValues(entry.details),
    ];
    for (const form of forms) {
      for (const value of values) {
        assert.ok(
          !value.includes(form),
          `${context}: diagnostic value leaked ${JSON.stringify(form)}`,
        );
      }
    }
  }
}

function verifyTargetedCollisions() {
  const recombination = emitValue('LONG_SECRETX', ['LONG_SECRET', ']X']);
  assert.equal(recombination.message, 'X');
  assert.equal(recombination.details.value, 'X');
  assertValueForms(
    recombination,
    allForms(['LONG_SECRET', ']X']),
    'recombination',
  );

  const entries = [];
  const circular = {};
  circular.self = circular;
  emitDiagnostic(
    {
      namespace: 'smoke',
      diagnostics: { emit: (entry) => entries.push(entry) },
    },
    {
      level: 'error',
      scope: 'git.clone',
      message: 'a',
      details: { value: 'a', nested: circular },
    },
    ['a'],
  );
  assert.equal(entries[0].message, '');
  assert.equal(entries[0].details.value, '');
  assert.ok(!entries[0].details.nested.self.includes('a'));
}

async function verifyDirectPrimitivesAndErrors() {
  const pullSetup = makePort(() => undefined);
  assert.deepEqual(await pullRebase(pullSetup.port, BASE_OPTIONS), {
    ok: true,
    result: 'up-to-date',
  });
  assert.equal(pullSetup.counts.fetches, 1);

  const pushSetup = makePort(() => undefined);
  assert.deepEqual(await push(pushSetup.port, BASE_OPTIONS), { ok: true });
  assert.equal(pushSetup.counts.pushes, 1);

  const pullFailure = makePort(() => undefined);
  pullFailure.port.fetch = async () => {
    throw new GitError('auth', '401');
  };
  assert.deepEqual(await pullRebase(pullFailure.port, BASE_OPTIONS), {
    ok: false,
    error: 'auth',
  });

  const pushFailure = makePort(() => {
    throw new GitError('auth', '403');
  });
  assert.deepEqual(await push(pushFailure.port, BASE_OPTIONS), {
    ok: false,
    error: 'auth',
  });

  assert.equal(asPullError(new GitError('conflict')), 'conflict');
  assert.equal(asPullError(new Error('offline')), 'network');
  assert.equal(asPushError(new GitError('auth', '403')), 'auth');
  assert.equal(asPushError(remoteAdvanceRejection()), 'conflict');
}

async function verifyCommitWorkflows() {
  function makeCommitPort() {
    const setup = makePort(() => undefined);
    setup.counts.added = [];
    setup.counts.commits = 0;
    setup.counts.statusReads = 0;
    Object.assign(setup.port, {
      statusMatrix: async () => {
        setup.counts.statusReads += 1;
        return [
          ['docs/added.md', 0, 2, 0],
          ['other/ignored.md', 0, 2, 0],
        ];
      },
      addFile: async (path) => {
        setup.counts.added.push(path);
      },
      removeFile: async () => {},
      commit: async () => {
        setup.counts.commits += 1;
      },
    });
    return setup;
  }

  const options = {
    rootPath: 'docs',
    message: 'Update docs',
    author: { name: 'Fixture', email: 'fixture@example.invalid' },
    branch: 'main',
    credentials: { username: 'fixture', password: 'FAKE_SMOKE_TOKEN' },
    remoteName: 'origin',
    namespace: 'smoke',
  };

  const direct = makeCommitPort();
  assert.deepEqual(
    await commitChanges(direct.port, {
      rootPath: options.rootPath,
      message: options.message,
      author: options.author,
      namespace: options.namespace,
    }),
    { ok: true, committed: true },
  );
  assert.deepEqual(direct.counts.added, ['docs/added.md']);
  assert.equal(direct.counts.commits, 1);
  assert.equal(direct.counts.fetches, 0);
  assert.equal(direct.counts.pushes, 0);

  const composed = makeCommitPort();
  assert.deepEqual(await commitAndSync(composed.port, options), {
    ok: true,
    committed: true,
    result: 'up-to-date',
  });
  assert.equal(composed.counts.commits, 1);
  assert.equal(composed.counts.fetches, 1);
  assert.equal(composed.counts.pushes, 1);

  const detached = makeCommitPort();
  detached.port.currentBranch = async () => null;
  assert.deepEqual(await commitAndSync(detached.port, options), {
    ok: false,
    error: 'conflict',
    commitCompleted: false,
  });
  assert.equal(detached.counts.statusReads, 0);
  assert.equal(detached.counts.commits, 0);
  assert.equal(detached.counts.fetches, 0);
  assert.equal(detached.counts.pushes, 0);

  const failure = makeCommitPort();
  const entries = [];
  const credentials = {
    username: 'commit-user',
    password: 'FAKE_COMMIT_TOKEN',
  };
  failure.port.commit = async () => {
    throw new Error(
      `commit rejected ${credentials.username} ${credentials.password}`,
    );
  };
  assert.deepEqual(
    await commitAndSync(failure.port, {
      ...options,
      credentials,
      diagnostics: { emit: (entry) => entries.push(entry) },
    }),
    { ok: false, error: 'network', commitCompleted: false },
  );
  assert.equal(failure.counts.pushes, 0);
  assertEntryForms(
    entries,
    allForms([credentials.username, credentials.password]),
    'commit redaction',
  );
}

async function verifyScheduler() {
  let nextHandle = 0;
  const timers = new Map();
  const timing = {
    now: () => 0,
    setTimeout: (callback, delay) => {
      const handle = ++nextHandle;
      timers.set(handle, { callback, delay });
      return handle;
    },
    clearTimeout: (handle) => {
      timers.delete(handle);
    },
  };
  const calls = [];
  const scheduler = new WriteScheduler({
    commitOnly: async () => ({ ok: true, committed: true }),
    commitAndSync: async (message) => {
      calls.push(message);
      return { ok: true, committed: true, result: 'up-to-date' };
    },
    sync: async () => ({ ok: true, result: 'up-to-date' }),
    refresh: () => calls.push('refresh'),
    namespace: 'smoke',
    timing,
  });

  scheduler.record('Add book');
  scheduler.record('Move book');
  assert.equal(scheduler.pendingCount, 2);
  assert.deepEqual(await scheduler.flush(), {
    ok: true,
    committed: true,
    result: 'up-to-date',
  });
  assert.deepEqual(calls, ['Add book\nMove book', 'refresh']);
  assert.equal(scheduler.pendingCount, 0);
  assert.equal(timers.size, 0);
}

function verifyDifferentialCases() {
  const samples = [
    'ascii',
    'a@b +%ü',
    'päss🔐',
    '\u0000',
    '\u007f',
    '\u0080',
    '\u07ff',
    '\u0800',
    '\ud7ff',
    '\ue000',
    '\uffff',
    '\u{10000}',
    '\u{10ffff}',
    '\ud800',
    '\udc00',
    'A\ud800B',
    '\ud800\udc00',
    '\ud800A',
    '\udc00\ud800',
    'x\udbff\udfffy',
  ];
  for (const codePoint of [
    0x1, 0x7f, 0x80, 0x7ff, 0x800, 0xd7ff, 0xe000, 0xffff, 0x10000, 0x10ffff,
  ]) {
    samples.push(`pre${String.fromCodePoint(codePoint)}post`);
  }

  let checked = 0;
  for (const value of samples) {
    checked += 1;
    const forms = expandDiagnosticSecrets([value]);
    const latin1 = Buffer.from(value, 'utf8').toString('latin1');
    assert.ok(forms.includes(latin1), `latin1 missing for ${value}`);
    // Independent WHATWG oracle: URLSearchParams shares the
    // application/x-www-form-urlencoded serializer and, unlike
    // encodeURIComponent, never throws on lone surrogates (USVString).
    const standard = standardForm(value);
    assert.ok(forms.includes(value), `raw form missing for ${value}`);
    assert.ok(
      forms.includes(lowerPercents(value)),
      `lowercase canonical form missing for ${value}`,
    );
    assert.ok(forms.includes(standard), `standard form missing for ${value}`);
    assert.ok(
      forms.includes(lowerPercents(standard)),
      `lowercase standard form missing for ${value}`,
    );
    assert.ok(
      forms.includes(standardForm(standard)),
      `double standard form missing for ${value}`,
    );
    assert.ok(
      forms.includes(lowerPercents(standardForm(standard))),
      `lowercase double standard form missing for ${value}`,
    );
    // Only the encoder calls may throw (lone surrogates). The coverage
    // assertions stay OUTSIDE the try: swallowing them here would let a
    // missing form pass silently, which is exactly what a gate must prevent.
    let expected = [];
    try {
      const component = encodeURIComponent(value);
      const uri = encodeURI(value);
      const legacy = component.replace(/%20/g, '+');
      const uriLegacy = uri.replace(/%20/g, '+');
      expected = [
        component,
        uri,
        lowerPercents(uri),
        legacy,
        lowerPercents(legacy),
        lowerPercents(component),
        uriLegacy,
        lowerPercents(uriLegacy),
        encodeURIComponent(component),
      ];
    } catch {
      // Lone surrogates: encodeURI/encodeURIComponent throw, while the raw,
      // standard-form and latin1 oracles above still apply.
    }
    for (const form of expected) {
      assert.ok(forms.includes(form), `URI form missing for ${value}: ${form}`);
    }
    const entry = emitValue(value, [value]);
    assert.equal(entry.message, '[redacted]');
    assert.equal(entry.details.value, '[redacted]');
    assertValueForms(
      entry,
      allForms([value]),
      `differential ${JSON.stringify(value)}`,
    );
  }
  assert.equal(checked, 30);
  return checked;
}

function verifyExhaustiveCombinations() {
  const atoms = [
    'a',
    'red',
    'acted',
    ']X',
    '[',
    ']',
    'X',
    ':',
    '[redacted]',
    '[circular]',
    'LONG_SECRET',
    'ü',
    '🔐',
    'a@b +%ü',
    'päss🔐',
    '\ud800',
  ];
  const texts = new Set(atoms);
  for (const left of atoms) {
    for (const right of atoms) {
      texts.add(left + right);
      texts.add(`https://${left}:${right}@example.invalid/repo.git`);
    }
  }
  const secretSets = [
    ...atoms.map((value) => [value]),
    ['red', 'acted'],
    ['a', 'red'],
    ['LONG_SECRET', ']X'],
    ['[redacted]', 'red'],
    ['circular', 'a'],
    ['ü', '🔐'],
    ['a@b +%ü', 'päss🔐'],
    ['\ud800', 'A\ud800B'],
  ];

  let checked = 0;
  for (const secrets of secretSets) {
    const forms = allForms(secrets);
    for (const text of texts) {
      checked += 1;
      const entry = emitValue(text, secrets);
      assertValueForms(
        entry,
        forms,
        `exhaustive ${JSON.stringify({ secrets, text })}`,
      );
    }
  }
  assert.equal(checked, 12_648);
  return checked;
}

function verifyTargetedForms() {
  // Fixtures where the standard form serializer differs from
  // encodeURIComponent/encodeURI. Deliberately outside the historical
  // differential (30) and exhaustive (12 648) counters.
  const fixtures = ['a~b', "a!b'c(d)e", 'a ~b'];
  for (const value of fixtures) {
    const standard = new URLSearchParams([['k', value]]).toString().slice(2);
    assert.notEqual(
      standard,
      encodeURIComponent(value),
      `fixture ${JSON.stringify(value)} must distinguish the standard form`,
    );
    const libForms = expandDiagnosticSecrets([value]);
    assert.ok(
      libForms.includes(standard),
      `standard form missing for ${JSON.stringify(value)}`,
    );
    const entry = emitValue(`token=${standard}`, [value]);
    assert.equal(entry.message, 'token=[redacted]');
    assertValueForms(
      entry,
      allForms([value]),
      `targeted ${JSON.stringify(value)}`,
    );
  }
}

function mixedPercentVariants(serialized) {
  // Variants where only a strict subset of percent triplets is lowercased.
  const matches = [...serialized.matchAll(/%[0-9A-F]{2}/g)];
  const variants = [];
  for (let mask = 1; mask < (1 << matches.length) - 1; mask += 1) {
    let result = '';
    let cursor = 0;
    matches.forEach((match, index) => {
      result += serialized.slice(cursor, match.index);
      const text = match[0];
      result += (mask & (1 << index)) === 0 ? text : text.toLowerCase();
      cursor = match.index + text.length;
    });
    variants.push(result + serialized.slice(cursor));
  }
  return variants;
}

function standardForm(value) {
  // Independent WHATWG oracle for the application/x-www-form-urlencoded
  // serialization; never throws, unlike encodeURIComponent.
  return new URLSearchParams([['k', value]]).toString().slice(2);
}

function coveredForms(value) {
  // Independent oracle set of the representations the contract covers. The
  // encoder calls are defensive because lone surrogates make them throw;
  // the raw, standard-form and latin1 oracles always apply.
  const standard = standardForm(value);
  const forms = new Set([
    value,
    lowerPercents(value),
    standard,
    lowerPercents(standard),
    standardForm(standard),
    lowerPercents(standardForm(standard)),
    Buffer.from(value, 'utf8').toString('latin1'),
  ]);
  try {
    const component = encodeURIComponent(value);
    const uri = encodeURI(value);
    const legacy = component.replace(/%20/g, '+');
    const uriLegacy = uri.replace(/%20/g, '+');
    for (const form of [
      component,
      uri,
      lowerPercents(uri),
      legacy,
      lowerPercents(legacy),
      lowerPercents(component),
      uriLegacy,
      lowerPercents(uriLegacy),
      encodeURIComponent(component),
    ]) {
      forms.add(form);
    }
  } catch {
    // Lone surrogates: only the non-throwing oracles above apply.
  }
  return forms;
}

function independentForms(secrets) {
  const forms = new Set();
  for (const secret of secrets) {
    if (!secret) continue;
    for (const form of coveredForms(secret)) forms.add(form);
  }
  return [...forms];
}

function allForms(secrets) {
  // Union of the library expansion and the independent oracles, so a form
  // dropped by the library still fails the no-leak assertions instead of
  // disappearing from the reference set (auto-referential blind spot).
  return [
    ...new Set([
      ...expandDiagnosticSecrets(secrets),
      ...independentForms(secrets),
    ]),
  ];
}

function encodeEveryByte(text) {
  return [...Buffer.from(text, 'utf8')]
    .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`)
    .join('');
}

function partialCaseVariants(serialized) {
  // Variants where only one hex digit of each triplet changes case.
  return [
    serialized.replace(
      /%([0-9A-F])([0-9A-F])/g,
      (match, first, second) => `%${first.toLowerCase()}${second}`,
    ),
    serialized.replace(
      /%([0-9A-F])([0-9A-F])/g,
      (match, first, second) => `%${first}${second.toLowerCase()}`,
    ),
  ];
}

function htmlEntityVariants(text) {
  // Decimal and hexadecimal HTML entities for non-ASCII characters.
  const variants = [[], []];
  for (const character of text) {
    const code = character.codePointAt(0);
    if (code < 0x80) continue;
    variants[0].push(`&#${code};`);
    variants[1].push(`&#x${code.toString(16).toUpperCase()};`);
  }
  return variants.map((parts) => parts.join(''));
}

function innerLowercaseDouble(serialized) {
  // Lowercase the hex digits following an encoded percent sign (%25), which
  // are the inner triplet of a double-encoded form.
  return serialized.replace(
    /%25([0-9A-F]{2})/g,
    (match, hex) => `%25${hex.toLowerCase()}`,
  );
}

function verifyExcludedForms() {
  // Contract boundary: these representations are intentionally NOT matched.
  // Pin them so widening coverage requires a spec change rather than
  // happening silently, and so the gate cannot pass vacuously. Candidates
  // are derived from every covered base (canonical, standard, component,
  // URI and legacy forms) so no excluded cell stays silent.
  const cases = [
    '/ü ',
    '/%',
    '~ ',
    '~',
    'abc',
    'ab%CDef',
    'a/b c',
    'ü/x y',
    'a b',
  ];
  let effective = 0;
  const perCase = new Map();
  for (const value of cases) {
    const forms = new Set(expandDiagnosticSecrets([value]));
    const included = coveredForms(value);
    const standard = standardForm(value);
    const bases = [value, standard];
    try {
      const component = encodeURIComponent(value);
      const uri = encodeURI(value);
      bases.push(
        component,
        uri,
        component.replace(/%20/g, '+'),
        uri.replace(/%20/g, '+'),
      );
    } catch {
      // Fixtures never contain lone surrogates; keep the gate total anyway.
    }
    const candidates = [
      encodeURI(encodeURI(value)),
      standard.replace(/\+/g, '%20'),
      encodeEveryByte(value),
      Buffer.from(value, 'utf8').toString('base64'),
      ...htmlEntityVariants(value),
      innerLowercaseDouble(standardForm(standard)),
    ];
    try {
      // Inner-lowercase of the double URI-component form as well, so both
      // double bases are pinned rather than only the standard one.
      candidates.push(
        innerLowercaseDouble(encodeURIComponent(encodeURIComponent(value))),
      );
    } catch {
      // Fixtures never contain lone surrogates; keep the gate total anyway.
    }
    for (const base of bases) {
      candidates.push(
        ...mixedPercentVariants(base),
        ...partialCaseVariants(base),
      );
    }
    assert.ok(
      candidates.length > 0,
      `exclusion fixtures must generate candidates for ${JSON.stringify(value)}`,
    );
    let caseEffective = 0;
    for (const candidate of candidates) {
      // Skip empty candidates (for example HTML entities on an ASCII-only
      // fixture): asserting on them would be vacuous. Also skip candidates
      // that coincide with a covered form (a triplet without hex letters
      // lowercases to itself).
      if (!candidate || included.has(candidate)) continue;
      effective += 1;
      caseEffective += 1;
      assert.ok(
        !forms.has(candidate),
        `excluded form unexpectedly matched for ${JSON.stringify(value)}: ${candidate}`,
      );
    }
    perCase.set(value, caseEffective);
  }
  // Guard against a vacuous gate, globally and for every fixture: each case
  // must contribute at least one real exclusion assertion.
  assert.ok(effective > 0, 'exclusion boundary gate must not be vacuous');
  for (const [value, count] of perCase) {
    assert.ok(
      count > 0,
      `exclusion fixture ${JSON.stringify(value)} must not be vacuous`,
    );
  }
  return effective;
}

function verifyEncodedCredentialTexts() {
  // Independent-oracle sweep: credential-bearing texts produced by real
  // serializers (URLSearchParams, encodeURIComponent, encodeURI and their
  // lowercase/legacy variants) must be redacted, not only raw texts. This
  // closes the blind spot of the historical exhaustive sweep, whose texts
  // are all raw.
  const secretSets = [
    ['päss/word'],
    ['a/ü'],
    ['~ü '],
    ['a@b +%ü', 'päss🔐'],
    ['red', 'acted'],
    ['user', 'user123'],
    ['A\ud800B'],
    ['ab%CDef'],
    ['a/b c'],
    ['ü/x y'],
    ['~'],
    ['a b'],
  ];
  let checked = 0;
  for (const secrets of secretSets) {
    const libForms = expandDiagnosticSecrets(secrets);
    const forms = allForms(secrets);
    for (const secret of secrets) {
      if (!secret) continue;
      const standard = standardForm(secret);
      // Distinct oracle forms only: several serializers coincide on
      // alphanumeric secrets, and the counter must reflect real texts.
      const oracles = new Set([
        secret,
        lowerPercents(secret),
        standard,
        lowerPercents(standard),
        standardForm(standard),
        lowerPercents(standardForm(standard)),
        Buffer.from(secret, 'utf8').toString('latin1'),
      ]);
      try {
        const component = encodeURIComponent(secret);
        const uri = encodeURI(secret);
        const legacy = component.replace(/%20/g, '+');
        const uriLegacy = uri.replace(/%20/g, '+');
        for (const form of [
          component,
          uri,
          lowerPercents(uri),
          legacy,
          lowerPercents(legacy),
          lowerPercents(component),
          uriLegacy,
          lowerPercents(uriLegacy),
          encodeURIComponent(component),
        ]) {
          oracles.add(form);
        }
      } catch {
        // Lone surrogates make encodeURI/encodeURIComponent throw; the
        // URLSearchParams oracle above still applies (USVString replacement).
      }
      for (const encoded of oracles) {
        // Oracle -> library direction: every independently computed form must
        // be covered, so dropping a form from the expansion fails the gate.
        assert.ok(
          libForms.includes(encoded),
          `oracle form not covered for ${JSON.stringify(secret)}: ${encoded}`,
        );
        for (const text of [
          `fatal https://user:${encoded}@example.invalid/repo.git`,
          `token=${encoded}`,
        ]) {
          checked += 1;
          const entry = emitValue(text, secrets);
          assertValueForms(
            entry,
            forms,
            `encoded credential ${JSON.stringify({ secrets, text })}`,
          );
        }
      }
    }
  }
  assert.ok(checked > 0, 'encoded credential sweep must not be vacuous');
  return checked;
}

function verifyNonStringPrimitives() {
  // Bigint is stringified by the sanitizer and must go through redaction.
  // Plain numbers and booleans keep their type: credentials are
  // caller-supplied strings, so they are documented as non-vectors.
  const entries = [];
  emitDiagnostic(
    {
      namespace: 'smoke',
      diagnostics: { emit: (entry) => entries.push(entry) },
    },
    {
      level: 'error',
      scope: 'git.clone',
      message: 'count',
      details: { count: 12345n, ratio: 12345, flag: true },
    },
    ['12345'],
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].details.count, '[redacted]');
  assert.equal(entries[0].details.ratio, 12345);
  assert.equal(entries[0].details.flag, true);
}

async function verifyRawOutcomeDetail() {
  // Contract: CloneOutcome.detail is raw and must be sanitized by the caller,
  // while the diagnostic entries emitted for the same failure are redacted.
  const credentials = { username: 'detail-user', password: 'päss/word' };
  const entries = [];
  const port = Object.create(GitPort.prototype);
  port.listServerRefs = async () => {
    throw new Error(
      'fatal https://detail-user:p%c3%a4ss/word@example.invalid/repo.git',
    );
  };
  const outcome = await cloneRepository(port, {
    remoteUrl: 'https://example.invalid/repo.git',
    credentials,
    remoteName: 'origin',
    namespace: 'detail-smoke',
    resetRepository: async () => {},
    diagnostics: { emit: (entry) => entries.push(entry) },
  });
  const forms = allForms([credentials.username, credentials.password]);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error, 'internal');
  assert.equal(typeof outcome.detail, 'string');
  assert.ok(
    outcome.detail.includes('p%c3%a4ss/word'),
    'outcome detail must remain raw for the caller',
  );
  assert.ok(entries.length > 0);
  assertEntryForms(entries, forms, 'raw outcome detail diagnostics');

  // Demonstrate the documented caller-side sanitization with the exported
  // collision-safe helper. Sequential split/join replacement is unsafe and
  // must not be used here: it can leave credentials visible.
  const sanitized = redactDiagnosticText(outcome.detail, [
    credentials.username,
    credentials.password,
  ]);
  for (const form of forms) {
    assert.ok(
      !sanitized.includes(form),
      `caller sanitization left ${JSON.stringify(form)}`,
    );
  }

  // The helper must stay collision-safe where sequential replacement fails.
  const collisionForms = allForms(['red', 'acted']);
  const collision = redactDiagnosticText(
    'https://red:acted@example.invalid/repo.git',
    ['red', 'acted'],
  );
  assert.equal(collision, 'https://:@example.invalid/repo.git');
  for (const form of collisionForms) {
    assert.ok(
      !collision.includes(form),
      `helper collision fallback left ${JSON.stringify(form)}`,
    );
  }
}

await verifyBuiltSurface();
await verifySyncWorkflows();
await verifyDirectPrimitivesAndErrors();
await verifyCommitWorkflows();
await verifyScheduler();
await verifyBuiltCloneRedaction();
await verifyRawOutcomeDetail();
verifyTargetedCollisions();
verifyNonStringPrimitives();
const differentialCount = verifyDifferentialCases();
const exhaustiveCount = verifyExhaustiveCombinations();
verifyTargetedForms();
const encodedCount = verifyEncodedCredentialTexts();
const exclusionCount = verifyExcludedForms();

console.log(
  `smoke ok: built exports/declarations, workflows/redaction/scheduler, built clone collisions, raw outcome detail contract, ${differentialCount} differential cases (URLSearchParams oracle), ${exhaustiveCount} exhaustive combinations, targeted standard-form fixtures, ${encodedCount} encoded credential texts, ${exclusionCount} exclusion boundary assertions (mixed and partial percent-case, inner-lowercase double on both double bases, double encodeURI, hybrid, unreserved-encoded, Base64, HTML entities)`,
);
