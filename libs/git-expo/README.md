# @anthonypena/git-expo

**Experimental — version `0.2.0`.** The API and behavior contracts may change while the package is evaluated in consuming applications.

Expo filesystem client and composed Git port for `@anthonypena/git-core`, built on `@anthonypena/git-isomorphic`. Every Expo boundary — the document directory, the repository identity, the LegacyFS API, the HTTP client and the diagnostic observer — is injected by the caller; nothing is hardcoded to an application, and no singleton is exported.

The package is split into three entry points by runtime so the pure root stays importable under bare Node:

| Entry point                 | Runtime          | Contents                                                                             |
| --------------------------- | ---------------- | ------------------------------------------------------------------------------------ |
| `@anthonypena/git-expo`     | Pure (bare Node) | URI/path helpers, the parameterized path factory, filesystem-error and stats helpers |
| `@anthonypena/git-expo/fs`  | Expo             | The injectable Expo legacy filesystem client factory                                 |
| `@anthonypena/git-expo/git` | Expo             | The composed Expo Git-port factory                                                   |

Only the `/fs` and `/git` subpaths reference Expo, and only through a lazy default that loads `expo-file-system/legacy` when no fake is injected — so every module stays importable under plain Node and every test injects a fake without module mocks.

## Installation

### npm

```bash
npm install @anthonypena/git-expo
```

The initial `0.1.0` release was published after explicit approval. Any corrective version remains a separately approved publication gate.

### Local `file://` or `npm link`

From the consuming application, replace `/path/to/js-libs` with the local workspace path:

```bash
npm install --no-save file:///path/to/js-libs/libs/git-expo
# or
npm link /path/to/js-libs/libs/git-expo
```

Rebuild and reinstall or relink after every package change. `expo-file-system` is a **peer dependency** (Expo SDK 58), so the consuming app provides it and no duplicate Expo package is bundled.

## Import and examples

### Pure root: helpers and the path factory

```ts
import {
  createPaths,
  decodeUriPath,
  parentDir,
  toFsError,
  toStats,
} from '@anthonypena/git-expo';

// The caller supplies the document directory and repository identity.
const paths = createPaths({
  documentDirectory: 'file:///data/user/0/com.example%40app/files/Documents/',
  repoDirName: 'notes',
});

console.log(paths.workDir);
// '/data/user/0/com.example@app/files/Documents/notes/work'
console.log(decodeUriPath('file:///a%2520b')); // '/a b' (decodes until stable)
console.log(parentDir('/a/b/c')); // '/a/b'
console.log(paths.resolvePath('config.json'));
// '/data/user/0/com.example@app/files/Documents/notes/work/config.json'
console.log(paths.toUri(`${paths.workDir}/config.json`));
// 'file:///data/user/0/com.example%40app/files/Documents/notes/work/config.json'

const missing = toFsError(new Error('FileNotFoundException: nope'), '/x');
console.log((missing as { code?: string }).code); // 'ENOENT'

const stats = toStats({
  exists: true,
  isDirectory: false,
  size: 10,
  modificationTime: 1_700_000_000,
});
console.log(stats.mode.toString(8)); // '100644'
```

This example runs in `src/readme-examples.spec.ts` under bare Node. The root entry point has no static Expo or React Native import and embeds no application name.

### `/fs`: the injectable Expo filesystem client

```ts
import { createPaths } from '@anthonypena/git-expo';
import {
  createExpoFsClient,
  type LegacyFileSystem,
} from '@anthonypena/git-expo/fs';

// Inject a fake (or the real expo-file-system/legacy on device).
const files = new Map<string, string>();
const fake: LegacyFileSystem = {
  async readAsStringAsync(uri) {
    const value = files.get(uri);
    if (value === undefined) throw new Error('FileNotFoundException: missing');
    return value;
  },
  async writeAsStringAsync(uri, contents) {
    files.set(uri, contents);
  },
  async makeDirectoryAsync() {},
  async deleteAsync(uri) {
    files.delete(uri);
  },
  async readDirectoryAsync() {
    return [...files.keys()];
  },
  async moveAsync({ from, to }) {
    const value = files.get(from);
    if (value !== undefined) {
      files.set(to, value);
      files.delete(from);
    }
  },
  async getInfoAsync(uri) {
    const value = files.get(uri);
    return value === undefined
      ? { exists: false }
      : {
          exists: true,
          isDirectory: false,
          size: value.length,
          modificationTime: 0,
        };
  },
};

const paths = createPaths({
  documentDirectory: 'file:///docs/',
  repoDirName: 'notes',
});
const client = await createExpoFsClient({
  paths,
  legacyFs: fake,
  namespace: 'example',
});

await client.promises.writeFile('hello.md', '# Hi');
console.log(await client.promises.readFile('hello.md', { encoding: 'utf8' })); // '# Hi'
```

This example runs in `src/readme-examples.spec.ts`. Because `legacyFs` is supplied, the factory returns the `ExpoFsClient` **synchronously** (the `await` above is optional and harmless). When `legacyFs` is omitted the factory instead returns a `Promise` and lazily defaults to `expo-file-system/legacy` (loaded only on demand, so plain Node never loads Expo when a fake is injected).

### `/git`: the composed Expo Git port

```ts
import { createExpoGitPort } from '@anthonypena/git-expo/git';

const port = await createExpoGitPort({
  documentDirectory: 'file:///docs/', // caller-supplied Expo document directory
  repoDirName: 'notes', // caller-supplied repository identity
  remoteName: 'origin',
  namespace: 'my-app',
  // Optional injections (defaults are confined to this Expo entry point):
  // legacyFs: myLegacyFs,        // defaults to expo-file-system/legacy
  // http: myHttpClient,          // defaults to a traced isomorphic-git/http/web
  // diagnostics: myObserver,
});

await port.resetSandbox(); // recreate the Git and worktree directories
// …then drive git-core workflows (cloneRepository, pullRebase, syncRepository)
// or the delegated primitives (fetch, push, log, statusMatrix, …).
const content = await port.readWorkFile('README.md'); // string | null
```

When `legacyFs` is supplied (as a consumer with a statically imported LegacyFS would), `createExpoGitPort` returns the `ExpoGitPort` **synchronously**, so the `await` is optional; when `legacyFs` is omitted it returns a `Promise` and loads the Expo default lazily on invocation. Both forms share one composition path.

See [Build and validation](#build-and-validation) for the real local-remote integration tests that exercise this composition end to end.

## Public API

### Root — `@anthonypena/git-expo` (pure)

- `decodeUriPath(uri)` — strip `file://` and percent-decode until stable; invalid escapes are preserved rather than throwing.
- `parentDir(p)` — the parent directory of a path, without importing `path`.
- `createPaths(options)` — the parameterized path factory. `options`: `documentDirectory` (nullable; empty/undefined/null falls back to relative paths and segment-encoded absolute `file:///…` URIs), required `repoDirName`, optional `gitDirName` (default `repo.git`) and `workDirName` (default `work`). Returns `{ documentUri, documentPath, repoDir, gitDir, workDir, resolvePath, toUri }`. `resolvePath` passes absolute paths through (trailing slashes and a trailing `/.` removed) and anchors workdir-relative paths at the generated worktree; `toUri` passes existing `file://` URIs through, preserves Expo's encoded document prefix while segment-encoding the decoded suffix, and segment-encodes other paths. Relative fallback URIs receive a leading `/` so their first segment cannot become a URI authority.
- `toFsError(err, path)` — map an Expo missing-file failure (by `code` or message) to a Node-style `ENOENT` error; unrelated errors pass through unchanged.
- `toStats(info)` — convert structural Expo file info to the Node-compatible stats contract (file mode `0o100644`, directory mode `0o40755`, modification time × 1000, aliased timestamps, `size` default `0`).
- Types: `PathFactoryOptions`, `ExpoPaths`, `ExpoFileInfo`, `FsStats`.

### `/fs` — `@anthonypena/git-expo/fs`

- `createExpoFsClient(options)` — factory returning a promises-style `ExpoFsClient` (no singleton), with a synchronous/asynchronous **overload contract**:
  - When `options.legacyFs` is supplied (required), the client is built **synchronously** and returned directly as an `ExpoFsClient` (no `Promise`) — this supports synchronous per-mount `useValue` composition in consumers that already hold a statically imported LegacyFS.
  - When `legacyFs` is omitted, the built-in default LegacyFS loader (`defaultLegacyFsLoader`, overridable through the `@internal` `defaults.loadLegacyFs` test seam) loads `expo-file-system/legacy` **lazily on invocation** and a `Promise<ExpoFsClient>` is returned.
  - **Wide-options safety:** a wide-typed `ExpoFsClientOptions` variable returns `ExpoFsClient | Promise<ExpoFsClient>`, matching the runtime branch instead of unsoundly promising only a Promise. Use `ExpoFsClientOptionsWithLegacyFs` or `ExpoFsClientOptionsWithoutLegacyFs` to narrow the result; `await` is safe for every form.
  - `await` accepts both forms, so existing `await createExpoFsClient(...)` callers keep working unchanged. `options`: `paths` (the pure `resolvePath`/`toUri` closures), optional `legacyFs`, required `namespace` and optional `diagnostics` observer.
- The client preserves UTF-8 versus base64 reads/writes with an explicit `Buffer` import from `buffer`, including Node's `readFile(path, 'utf8')` form. Parents are created before writes and renames; only already-existing parents are tolerated, while permission/quota/I/O failures surface before the write or move. `rmdir`/`unlink` are idempotent even when a missing-path deletion rejects with `ENOENT`. LegacyFS rejections are mapped through `toFsError`, including stat/lstat, and unsupported `readlink`/`symlink` reject with `'symlinks not supported'`. Invalid-argument probes reject cleanly with `ERR_INVALID_ARG_TYPE`.
- A single operation wrapper emits one structured `git.fs` diagnostic through `@anthonypena/git-core` for unexpected failures (identifying the operation and path) and stays silent for the expected `ENOENT` and `ERR_INVALID_ARG_TYPE` probes.
- `client.withDiagnosticSecrets(secrets)` returns a lightweight operation-scoped client sharing the same LegacyFS and paths. It redacts the supplied values from diagnostic error messages and paths; the base client stores no credentials. `createExpoGitPort` uses this seam automatically for each credential-bearing Git operation.
- The client is structurally assignable to `@anthonypena/git-isomorphic`'s `GitFsClient` without any `as never` cast.
- Types: `LegacyFileSystem`, `ExpoFsClientOptions`, `ExpoFsClientOptionsWithLegacyFs` (required-`legacyFs` synchronous options), `ExpoFsClientOptionsWithoutLegacyFs` (statically absent-`legacyFs` asynchronous options), `ExpoFsClient`, `ExpoFsPromises`, `ExpoFsFunction`, `ExpoFsClientDefaults` (`@internal` test seam).

### `/git` — `@anthonypena/git-expo/git`

- `createExpoGitPort(options)` — factory returning the composed `ExpoGitPort`, with the same synchronous/asynchronous **overload contract**:
  - When `options.legacyFs` is supplied (required), paths/fs/http/port are built **synchronously** and an `ExpoGitPort` is returned directly (no `Promise`) through the same composition path.
  - When `legacyFs` is omitted, the built-in default LegacyFS loader (`defaultLegacyFsLoader`, still async and overridable through the `@internal` `defaults.loadLegacyFs` test seam) loads `expo-file-system/legacy` lazily on invocation and a `Promise<ExpoGitPort>` is returned.
  - **Wide-options safety:** a wide-typed `ExpoGitPortOptions` variable returns `ExpoGitPort | Promise<ExpoGitPort>`, matching the runtime branch instead of unsoundly promising only a Promise. Use `ExpoGitPortOptionsWithLegacyFs` or `ExpoGitPortOptionsWithoutLegacyFs` to narrow the result; `await` is safe for every form.
  - `await` accepts both forms, so existing `await createExpoGitPort(...)` callers keep working unchanged. Required: `documentDirectory`, `repoDirName`, `remoteName`, `namespace`. Optional: `gitDirName`, `workDirName`, `legacyFs`, `http`, `diagnostics`. No singleton is exported and no application identity is hardcoded.
- `composeExpoGitPort({ port, paths, legacyFs })` — the internal composition seam: build the composed port around an already-constructed `IsomorphicGitPort` (used by focused delegation tests; the public factory supplies the real `git-isomorphic` implementation).
- The composed object delegates every `@anthonypena/git-core` primitive plus `listWorkFiles()` and `logPath()` to the `git-isomorphic` port with the same filesystem, directories, HTTP, remote and diagnostics configuration — results and errors pass through unchanged, and no Git algorithm is duplicated. Credential-bearing calls create temporary scoped filesystem/HTTP clients so filesystem messages/paths and HTTP response previews redact both supplied credential values without shared mutable state or credential persistence. Custom clients without the optional seam own their diagnostics contract. It adds:
  - `resetSandbox()` — create the repository parent, idempotently delete the Git and worktree directories, then recreate both in the current order.
  - `readWorkFile(rel)` — UTF-8 read through LegacyFS, returning `null` on any failure (the one explicitly nullable read).
  - `writeWorkFile(rel, content)` — direct UTF-8 overwrite without implicit parent creation.
  - `makeWorkDir(rel)` — recursive directory creation with parents.
- The composed object satisfies an app-style extended port (core primitives + sandbox, worktree and debug reads) structurally, without importing the application class.
- Types: `ExpoGitPort`, `ExpoGitPortOptions`, `ExpoGitPortOptionsWithLegacyFs` (required-`legacyFs` synchronous options), `ExpoGitPortOptionsWithoutLegacyFs` (statically absent-`legacyFs` asynchronous options), `ComposeExpoGitPortOptions`, `ExpoGitPortDefaults` (`@internal` test seam).

## Dependencies

- Runtime dependencies: `@anthonypena/git-core`, `@anthonypena/git-isomorphic`, `isomorphic-git` (the default Smart HTTP web client) and `buffer` (the explicit `Buffer` import).
- Peer dependency: `expo-file-system` `^58.0.0` (Expo SDK 58) — provided by the consuming app, never bundled, so no duplicate Expo package appears in the app.
- Development dependency: `expo-file-system` `~58.0.16` (the same SDK 58 range the consuming app declares) so local typechecks use the real Expo types. It is a normal standalone registry dependency installed with the workspace's default pnpm behavior (`autoInstallPeers=true`); the package has no `link:` or consumer-specific path and installs standalone.
- No Angular, SecureStore, `ConnectionInfo`, credential-key, application-logger or PAL import exists in the source or the manifest.
- Development tooling follows the workspace TypeScript, tsup, ESLint, Prettier and Vitest conventions.
- OpenSpec is declared locally as `@fission-ai/openspec` `~2.3.0`, not at the workspace root.

## Supported platforms and limits

- Plain TypeScript on Node.js `>=20` for the pure root, published as ESM with declarations; the `/fs` and `/git` entry points target an Expo (React Native/Metro) runtime.
- The caller supplies the document directory, repository identity, LegacyFS API, HTTP client and diagnostic namespace; the Expo and HTTP defaults exist only inside the `/fs` and `/git` entry points.
- Real Expo permission-scope and encoded-URI behavior is **an explicit on-device gate** in the consuming app's integration change — it is not validated by this package's Node tests. The Node tests inject fakes and a Node-backed LegacyFS fake.
- Nullable worktree reads (`readWorkFile`) preserve the characterized `null`-on-failure contract; any observability change requires a separate behavior change.
- Secure credential storage, `ConnectionInfo`, credential keys and PAL workflows remain consumer responsibilities and are out of scope here. Redaction scopes are temporary operation clients, not a credential store.
- Real interoperability tests require the system Git (`git http-backend`) on the host; they use a disposable localhost remote and never touch the external network or real credentials.
- Native builds and publication of any corrective version remain separately approved gates.

## Build and validation

From the `js-libs` workspace root:

```bash
pnpm --filter @anthonypena/git-expo build
pnpm --filter @anthonypena/git-expo test
pnpm --filter @anthonypena/git-expo test:node
pnpm --filter @anthonypena/git-expo test:integration
pnpm --filter @anthonypena/git-expo typecheck
pnpm --filter @anthonypena/git-expo lint
pnpm --filter @anthonypena/git-expo pretty
```

`test` runs the pure, fake-LegacyFS, composition and real local Smart HTTP integration tests, then `test:node`, which rebuilds and executes `scripts/smoke-node.mjs` in plain Node. The smoke imports all three built package exports, checks declarations and shared chunks, verifies the pure-root import graph, exercises URI fallbacks, synchronous/asynchronous factories, operation-scoped filesystem redaction and the composed port with fake LegacyFS/HTTP. `test:integration` runs only the integration layer (`vitest run src/integration`).

The stdin regression suite uses Vitest `describe.each` to run all five cases 10 times (**50 tests**), with isolated fixtures and cleanup for every repetition. This is a native test declaration, not a shell loop or Vitest retry flag. The plain-Node smoke is a permanent default-test gate; run it independently with `test:node`.

### Real interoperability tests

The integration layer starts a disposable Smart HTTP remote per test (a temporary bare repository seeded with one commit, served by `git http-backend` behind a local CGI gateway on an ephemeral `127.0.0.1` port) and composes the **public** `createExpoGitPort` factory over a Node-backed LegacyFS fake rooted at a temporary document directory, using the factory's default traced web HTTP client. It exercises real clone/push round trips, a fetch fast-forward, divergent-history rebases without repository user configuration, a conflicting edit with automatic pre-pull branch/worktree restoration, and the remote-advance retry through the composed port and `@anthonypena/git-core`.

Limits and prerequisites:

- Requires the system Git (`git http-backend`) on the host; the suite fails fast with a clear message when it is missing.
- Loopback only: no external network and no developer credential is used; credentials in the tests are dummy values the fixture never challenges.
- Every test cleans up its server, sockets and temporary repositories, including on startup failure.
- Divergent fixtures do not configure repo-local `user.name` or `user.email`; cherry-pick identity fallback, explicit-configuration priority and fresh replay metadata are inherited from `@anthonypena/git-isomorphic`, with no additional Expo identity behavior.
- Real on-device Expo behavior (permission scopes, encoded-URI handling) remains an explicit gate in the consuming app's integration change.

## OpenSpec

This package owns its setup in `openspec/`; the workspace root has no shared OpenSpec configuration for new libs.

From this package directory:

```bash
pnpm run openspec -- --version
pnpm run openspec -- validate lot-2-git-expo --strict
```

## License

MIT
