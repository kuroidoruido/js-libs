# @anthonypena/second-brain-app-kit

**Experimental — version `0.1.0`.** Application contracts, canonical configuration and repository composition for local-first apps. API and behavior contracts may change during evaluation in consuming applications.

## Installation

### npm

After an explicitly approved publication:

```bash
npm install @anthonypena/second-brain-app-kit
```

Publication is a separate action requiring explicit approval.

### Local `file://` or `npm link`

From the consuming application:

```bash
npm install --no-save file:///path/to/js-libs/libs/second-brain-app-kit
# or
npm link /path/to/js-libs/libs/second-brain-app-kit
```

Rebuild and reinstall or relink after every package change.

## Import and example

```js
import {
  ConfigAdapter,
  MarkdownDocumentAdapter,
} from '@anthonypena/second-brain-app-kit';

class Config extends ConfigAdapter {
  decode(source) {
    return { ok: true, value: { source } };
  }

  encode(value) {
    return { ok: true, value: value.source };
  }
}

class Documents extends MarkdownDocumentAdapter {
  parse(source, path) {
    return { source, path };
  }

  apply(source, command) {
    return command(source);
  }
}

const config = new Config();
const documents = new Documents();
const section = {
  id: 'language',
  label: 'settings.general.title',
  preferenceKey: 'preferences.language',
  metadata: { options: ['system', 'fr', 'en'] },
};

console.log(config.decode('canvas'));
console.log(config.encode({ source: 'canvas' }));
console.log(documents.parse('source', 'year.md'));
console.log(documents.apply('source', () => null));
console.log(section);
```

The example uses only caller-owned fakes. The rejected document edit logs `null` and performs no storage I/O. `src/readme-example.spec.ts` executes this snippet from the README.

## Public API

- `ConfigAdapter<T>` defines `decode(source): ConfigResult<T>` and `encode(value): ConfigResult<string>` for application-owned configuration mapping.
- `MarkdownDocumentAdapter<TModel, TCommand>` defines `parse(source, path): TModel` and `apply(source, command): string | null`. Application commands own their effects; a rejected `null` edit is preserved without storage I/O.
- `SettingsSection<TMetadata>` is read-only data with `id`, `label`, `preferenceKey` and application-owned `metadata`; it has no UI runtime dependency.
- `ConfigResult<T>` is `{ ok: true, value } | { ok: false, error }`, with `ConfigCodecError` carrying `kind`, `path` and a safe `message`.

The root entry exports these contracts. Canonical codec and registry APIs are documented in their sections, and `./expo` exposes Expo repository composition.

## Canonical configuration

`decodeCanonicalConfig(source)` and `encodeCanonicalConfig(value)` are pure functions returning `ConfigResult`. `CanonicalConfigAdapter` exposes the same operations through `ConfigAdapter<CanonicalConfig>`.

### Version-1 document

```json
{
  "version": 1,
  "username": "fixture-user",
  "primaryRepository": "personal",
  "repositories": [
    {
      "id": "personal",
      "url": "https://example.invalid/fixture/repo.git",
      "username": "fixture-forge-user",
      "credential": "personal-pat"
    }
  ],
  "projects": [{ "repository": "personal", "path": "books" }],
  "credentials": [
    { "id": "personal-pat", "ciphertext": "FAKE_CIPHERTEXT_NOT_A_SECRET" }
  ],
  "preferences": { "language": "fr" }
}
```

- `version`, `username`, `primaryRepository`, `repositories`, `projects`, `credentials` and `preferences` are required. `preferences` is an application-owned object and is never interpreted by the codec.
- Every repository requires string `id`, `url`, `username` and `credential` fields. Repository ids are unique. `primaryRepository` and every `projects[].repository` must reference an existing repository id.
- A project is identified by `(repository, path)`; that pair must be unique. The path is opaque to the codec and may be empty for an application repository root.
- Every credential envelope requires a unique string `id`. `repositories[].credential` must reference an existing envelope, and one envelope may be shared by multiple repositories. All other envelope fields are opaque: no encryption, decryption or cryptographic parameter validation occurs.
- Unknown fields are preserved at the root and inside repositories, projects, credentials and preferences. Array order is preserved.
- Encoding normalizes whitespace to two-space JSON with a trailing newline. Preservation is semantic, not byte-for-byte source formatting.

### Executable codec example

```js
import {
  decodeCanonicalConfig,
  encodeCanonicalConfig,
} from '@anthonypena/second-brain-app-kit';

const document = {
  version: 1,
  username: 'fixture-user',
  primaryRepository: 'personal',
  repositories: [
    {
      id: 'personal',
      url: 'https://example.invalid/fixture/repo.git',
      username: 'fixture-forge-user',
      credential: 'personal-pat',
    },
  ],
  projects: [{ repository: 'personal', path: 'books' }],
  credentials: [
    { id: 'personal-pat', ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET' },
  ],
  preferences: { language: 'fr', futureExtension: { preserve: true } },
};

const decoded = decodeCanonicalConfig(JSON.stringify(document));
if (!decoded.ok) throw new Error(decoded.error.path);
const encoded = encodeCanonicalConfig(decoded.value);
if (!encoded.ok) throw new Error(encoded.error.path);
console.log(JSON.parse(encoded.value));
```

`src/readme-example.spec.ts` executes this example and verifies the round-trip, including the unknown preference extension.

## Repository registry

`RepositoryRegistry` is constructed from a validated `CanonicalConfig`, an injected repository factory, a `CredentialResolver`, an explicit `remoteName` and a caller-supplied `branchFor(repositoryId)` callback.

- `getRepository(repositoryId)` caches one handle per repository id, including concurrent factory promises. Different ids have independent handles and mutable workflow state.
- `getProject(repositoryId, path)` uses the composite `(repository, path)` identity. Projects of one repository share its handle while retaining their own paths. Unknown repositories and paths return `not-found` without creating a handle.
- `CredentialResolver.resolve(repositoryId, credentialId)` receives only those two ids. The registry never reads or interprets credential envelope payloads and performs no cryptography.
- `sync(repositoryId)` resolves the branch and credentials, then passes `{ branch, remoteName, credentials }` unchanged to the handle. `GitCoreRepositoryHandle` delegates to `git-core` `syncRepository`; it also requires an explicit diagnostic `namespace` and accepts an optional diagnostics observer.
- `syncAll()` starts independent operations and returns a record keyed by repository id. One repository failure does not cancel another. The outer `RegistryResult` reports lookup/composition/resolver/branch failures; its successful value is the unchanged `git-core` `SyncOutcome`, which can itself be a conflict, auth or network failure.
- Registry errors use safe static messages and the kinds `not-found`, `factory`, `credential`, `branch` and `sync`. They never include envelope payloads, resolved credentials or raw caught-error messages.

### Executable registry example

```js
import {
  CredentialResolver,
  RepositoryRegistry,
} from '@anthonypena/second-brain-app-kit';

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
    {
      id: 'shared',
      url: 'https://example.invalid/shared.git',
      username: 'fixture-forge-user',
      credential: 'shared-pat',
    },
  ],
  projects: [
    { repository: 'personal', path: 'books' },
    { repository: 'personal', path: 'notes' },
    { repository: 'shared', path: 'notes' },
  ],
  credentials: [
    { id: 'personal-pat', ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET' },
    { id: 'shared-pat', ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET' },
  ],
  preferences: {},
};

const resolverCalls = [];
class Resolver extends CredentialResolver {
  async resolve(repositoryId, credentialId) {
    resolverCalls.push([repositoryId, credentialId]);
    return {
      ok: true,
      value: { username: repositoryId, password: credentialId },
    };
  }
}

const operations = [];
let factoryCalls = 0;
const registry = new RepositoryRegistry({
  config,
  resolver: new Resolver(),
  remoteName: 'upstream',
  branchFor: (repositoryId) => (repositoryId === 'personal' ? 'trunk' : 'main'),
  factory: ({ repository, remoteName }) => {
    factoryCalls += 1;
    return {
      id: repository.id,
      async sync(options) {
        operations.push({
          repositoryId: repository.id,
          branch: options.branch,
          remoteName: options.remoteName,
          remoteNameMatched: remoteName === options.remoteName,
          credentialsMatched:
            options.credentials.username === repository.id &&
            options.credentials.password === repository.credential,
        });
        return repository.id === 'personal'
          ? { ok: false, error: 'conflict' }
          : { ok: true, result: 'up-to-date' };
      },
    };
  },
});

(async () => {
  const books = await registry.getProject('personal', 'books');
  const notes = await registry.getProject('personal', 'notes');
  if (!books.ok || !notes.ok) throw new Error('Project lookup failed');

  const missing = await registry.getProject('personal', 'missing');
  const factoryCallsAfterLookups = factoryCalls;
  const syncAll = await registry.syncAll();

  operations.sort((left, right) =>
    left.repositoryId.localeCompare(right.repositoryId),
  );
  resolverCalls.sort((left, right) => left[0].localeCompare(right[0]));
  console.log({
    shared: books.value.repository === notes.value.repository,
    paths: [books.value.project.path, notes.value.project.path],
    missing: missing.ok ? 'unexpected' : missing.error.kind,
    factoryCallsAfterLookups,
    syncAll,
    operations,
    resolverCalls,
  });
})();
```

`src/readme-example.spec.ts` executes this example and verifies handle reuse, not-found behavior, id-only resolution, custom operation context and sync-all failure isolation. All credentials and URLs are explicit fakes.

## Expo entry

`createExpoRepositoryRegistry(options)` is exported only from `@anthonypena/second-brain-app-kit/expo`. It lazily composes `createExpoGitPort` from `@anthonypena/git-expo/git` and delegates synchronization to `GitCoreRepositoryHandle` and `git-core`.

In addition to the registry options, it requires:

- `documentDirectory`, `repoDirNameFor(repositoryId)` and optional `gitDirName`/`workDirName`; `repoDirNameFor` must return a distinct directory name for each repository id;
- explicit `remoteName` and diagnostic `namespace`, plus an optional diagnostics observer;
- optional `legacyFs` and `http` adapters. When omitted, `git-expo` loads its Expo defaults lazily.

The root entry never imports this module. The Expo entry still has no PAL or other business-format dependency.

### Executable Expo composition example

```js
import { CredentialResolver } from '@anthonypena/second-brain-app-kit';
import { createExpoRepositoryRegistry } from '@anthonypena/second-brain-app-kit/expo';

class Resolver extends CredentialResolver {
  async resolve(repositoryId, credentialId) {
    return {
      ok: true,
      value: { username: repositoryId, password: credentialId },
    };
  }
}

const registry = createExpoRepositoryRegistry({
  config: {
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
    projects: [{ repository: 'personal', path: 'books' }],
    credentials: [
      { id: 'personal-pat', ciphertext: 'FAKE_CIPHERTEXT_NOT_A_SECRET' },
    ],
    preferences: {},
  },
  resolver: new Resolver(),
  remoteName: 'upstream',
  branchFor: () => 'trunk',
  namespace: 'fixture-app',
  documentDirectory: 'file:///fake/documents/',
  repoDirNameFor: (repositoryId) => `repo-${repositoryId}`,
  // Composition-only fakes: this example calls no filesystem or Git method.
  legacyFs: {},
  http: {},
});

(async () => {
  const first = await registry.getRepository('personal');
  const second = await registry.getRepository('personal');
  const resolved = await registry.resolveCredentials('personal');
  if (!first.ok || !second.ok || !resolved.ok) {
    throw new Error('Expo composition failed');
  }
  console.log({
    id: first.value.id,
    reused: first.value === second.value,
    credentialsResolved: resolved.ok,
  });
})();
```

`src/readme-expo-example.spec.ts` executes this snippet through the real composition path with caller-owned fakes. It performs no network, filesystem or Git operation. Real synchronization requires complete LegacyFS/HTTP adapters or the Expo defaults.

## Errors

Configuration operations return discriminated results with stable error kinds and field paths:

- `invalid-json`: malformed JSON or a value that cannot be serialized;
- `invalid-document`: a root value that is not a JSON object;
- `missing-field`: a required field is absent, including an absent `version`;
- `invalid-field`: a known field has the wrong type or shape;
- `unsupported-version`: a declared version other than `1`;
- `duplicate-id`: a duplicate repository, project identity or credential id;
- `dangling-reference`: an unknown primary repository, project repository or credential reference.

Paths identify fields such as `version`, `repositories[0].id`, `projects[0].repository` and `credentials[0].id`. Errors never serialize credential envelopes, ciphertext, tokens or resolved credentials.

## Dependencies

- Runtime: `@anthonypena/git-core` and `@anthonypena/git-expo`, declared as `workspace:*` during local development.
- Peer: `expo-file-system` `^58.0.0` for the `./expo` entry.
- Development and OpenSpec tooling is declared locally in this package, not in the workspace-root manifest.

## Supported platforms and limits

- Node.js `>=20` for the root contracts, canonical codec and registry with injected fakes.
- The `./expo` entry requires an Expo-compatible consumer and the Legacy File System API; filesystem and credential resolution are injected.
- No Angular, React Native or PAL/business-format dependency is allowed in either entry.
- Credential cryptography, SecureStore, production migration, UI rendering and document scheduling/refresh lifecycle are outside lot 3.

## Build and validation

From the `js-libs` workspace root:

```bash
pnpm --filter @anthonypena/second-brain-app-kit build
pnpm --filter @anthonypena/second-brain-app-kit test
pnpm --filter @anthonypena/second-brain-app-kit typecheck
pnpm --filter @anthonypena/second-brain-app-kit lint
pnpm --filter @anthonypena/second-brain-app-kit pretty
```

`test` runs Vitest and then the plain-Node built-artifact smoke test through `test:node`.

## OpenSpec

The setup is local to this package in `openspec/`; the workspace root has no shared OpenSpec configuration for new libs.

```bash
pnpm --filter @anthonypena/second-brain-app-kit exec openspec validate --specs --strict
```

## License

MIT
