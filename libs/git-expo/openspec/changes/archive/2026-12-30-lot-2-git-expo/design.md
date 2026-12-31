# Design

## Context

`paths.ts` reads `LegacyFS.documentDirectory` at module import and hardcodes the Inku Kami repository name. `expo-fs.ts` imports the app logger and exports a singleton, while `git.adapter.ts` mixes those Expo operations with the isomorphic-git port and uses `expoFsClient as never`.

See `proposal.md` for scope and the two capability specs for required behavior.

## Goals / Non-Goals

**Goals:**

- Make every pure helper importable and testable under bare Node.
- Inject Expo APIs, repository identity and diagnostics while preserving current filesystem behavior.
- Compose the full structural Git port from `git-core` and `git-isomorphic` without Angular or application modules.

**Non-Goals:**

- No SecureStore, `ConnectionInfo`, credential keys, PAL workflows or application logger.
- No Angular injectable, application-specific singleton or hardcoded `inku-kami` path.
- No Inku Kami wiring, npm publication or native validation in this package change.

## Decisions

### 1. Split public entry points by runtime

Use three exports with separate tsup entries and declarations:

- `@anthonypena/git-expo`: pure URI/path, parent, error and stats helpers plus the pure path factory;
- `@anthonypena/git-expo/fs`: the Expo legacy filesystem factory;
- `@anthonypena/git-expo/git`: the composed Expo Git-port factory.

Only `/fs` and `/git` may statically import Expo. `/git` alone owns the default Smart HTTP web import. The root remains importable without Expo mocks or React Native.

Runtime dependencies are `git-core`, `git-isomorphic`, `isomorphic-git` for that default HTTP client and `buffer`. `expo-file-system` is a peer dependency aligned with Expo SDK 58 and a dev dependency for local typechecks, preventing a duplicate app bundle.

### 2. Replace path constants with a pure factory

The pure path factory accepts `documentDirectory`, required `repoDirName`, and generic Git/work directory names. It returns the encoded document URI, decoded document path, repository/Git/worktree paths and the `resolvePath`/`toUri` closures.

Preserve the decoded path layout and the historical prefix mapping, with explicit URI boundary corrections:

- strip `file://` and decode until stable, stopping cleanly on invalid escapes;
- resolve absolute paths by removing trailing slashes and `/.`, and anchor relative paths at the generated worktree;
- pass existing file URIs through, preserve Expo's encoded document prefix byte-for-byte, and segment-encode the decoded suffix as well as other paths;
- keep the empty/undefined/null `documentDirectory` fallback and `parentDir` behavior, but give relative fallback paths a leading `/` in their `file:///…` URI so the first segment cannot become an authority.

No path module reads Expo at import time and no application name is embedded.

### 3. Inject the Expo filesystem and diagnostics

The `/fs` factory accepts the pure path closures, an optional LegacyFS-compatible API defaulting to `expo-file-system/legacy`, namespace and optional observer. It returns the promises-style client rather than a singleton.

Export pure `toFsError` and `toStats` with structural input types. Preserve UTF-8 versus base64 reads/writes, including Node's string encoding form, parent creation before write/rename, `moveAsync` rename, stat/lstat mapping and unsupported readlink/symlink errors. Import `Buffer` explicitly from `buffer`.

Only an already-existing parent is tolerated; permission, quota and other parent failures are mapped and surfaced before any write/move. LegacyFS rejections are normalized through `toFsError` across operations, including stat/lstat, and `rmdir`/`unlink` remain idempotent even when a missing-path deletion rejects with `ENOENT`.

A single operation wrapper emits structured `git.fs` diagnostics through `git-core` for unexpected failures and stays silent for `ENOENT` and `ERR_INVALID_ARG_TYPE` probes. Use structural function types and verify against the `git-isomorphic` filesystem contract; do not use `as never` or recreate the app logger.

**Alternative considered:** retaining a shared singleton was rejected because lifetime and diagnostics configuration belong to each consumer repository.

### 4. Compose sandbox and worktree operations around the structural port

The `/git` factory requires `documentDirectory`, `repoDirName`, `remoteName` and `namespace`; it accepts optional LegacyFS, HTTP client and observer. Defaults exist only inside this Expo entry point: LegacyFS and `isomorphic-git/http/web`.

It creates the pure paths, Expo filesystem, traced HTTP and `git-isomorphic` port with the same configuration. The returned object delegates every core primitive plus `listWorkFiles()` and `logPath()` to that port and adds:

- `resetSandbox()`: create repository parent, idempotently delete Git/worktree, then recreate both in the current order;
- `readWorkFile()`: UTF-8 read through LegacyFS, returning `null` on any failure;
- `writeWorkFile()`: direct UTF-8 overwrite without implicitly creating parents;
- `makeWorkDir()`: recursive parent creation.

An internal composition seam accepts an already constructed structural port for focused delegation tests; the public factory supplies the real `git-isomorphic` implementation. No Git algorithm is duplicated and no app-owned abstract class is imported.

### 5. Test without Expo module mocks

Pure tests call helpers and path factories directly with encoded, double-encoded, invalid, custom and empty inputs. Filesystem tests inject a fake LegacyFS API and observer, covering all current read/write/mkdir/readdir/rmdir/unlink/rename/stat/lstat/link/probe scenarios without `vi.mock` for Expo.

Composition tests use the internal structural-port seam to verify delegation, reset order, nullable reads, UTF-8 writes and directory creation. Integration tests combine the real `git-isomorphic` local-remote fixture with a Node-backed LegacyFS fake to prove the composed object end to end. Real Expo permission-scope and encoded-URI behavior remains an explicit on-device gate in the Inku Kami integration change.

### 6. Synchronous/Asynchronous factory overloads (consumer-driven reconciliation)

A coordinated-consumer design issue required a backward-compatible reconciliation before Inku Kami integration: the integration design needs a **synchronous per-mount `useValue`** inside `mountOptions()`, with LegacyFS already statically imported by the consumer. Previously `createExpoFsClient` and `createExpoGitPort` were always `async` solely because they lazily imported Expo when `legacyFs` was omitted.

Both factories now use **TypeScript overload signatures over a shared synchronous builder**:

- `createExpoFsClient(options: ExpoFsClientOptionsWithLegacyFs): ExpoFsClient` — when `legacyFs` is supplied (required), the client is built synchronously and returned directly (no `Promise`).
- `createExpoFsClient(options: ExpoFsClientOptionsWithoutLegacyFs): Promise<ExpoFsClient>` — when `legacyFs` is statically omitted, the built-in default LegacyFS loader (`defaultLegacyFsLoader`) loads `expo-file-system/legacy` lazily on invocation and a `Promise` is returned.
- `createExpoGitPort(options: ExpoGitPortOptionsWithLegacyFs): ExpoGitPort` — when `legacyFs` is supplied, paths/fs/http/port are built synchronously and the port is returned directly through the same composition path.
- `createExpoGitPort(options: ExpoGitPortOptionsWithoutLegacyFs): Promise<ExpoGitPort>` — when `legacyFs` is statically omitted, the built-in default LegacyFS loader (`defaultLegacyFsLoader`, still async) loads `expo-file-system/legacy` lazily and a `Promise` is returned.
- Wide `ExpoFsClientOptions` / `ExpoGitPortOptions` variables return the corresponding explicit direct-value `|` `Promise` union.

All overloads funnel through one shared synchronous builder (`buildExpoFsClient` / `buildExpoGitPort`), so there is a single composition path. No static Expo import is added and the pure root is unchanged. `await` accepts a direct value, so every existing `await createExpoFsClient(...)` / `await createExpoGitPort(...)` caller keeps working unchanged; only call sites that explicitly required a `Promise` type needed updating (none did beyond the factory signatures themselves). The capability specs do not mandate async and are unchanged.

**Wide-options type safety:** overloads distinguish required LegacyFS (`...OptionsWithLegacyFs` → direct value), statically absent LegacyFS (`...OptionsWithoutLegacyFs` → `Promise`) and wide `...Options` variables (→ explicit direct-value `|` `Promise` union). Runtime dispatch still checks `legacyFs`, but a wide variable is no longer unsoundly typed as Promise-only. Consumers can narrow with the two specific option types or use `await`, which is safe for every branch.

**Default loader versus override:** the built-in Expo default LegacyFS loader is the internal `defaultLegacyFsLoader` (and, for `/git`, a traced `isomorphic-git/http/web` client). It is overridable through the optional `@internal defaults.loadLegacyFs` (and `defaults.createHttp`) test seam — that seam substitutes the built-in default for tests and is not itself the default. To keep the omitted-path lazy default deterministically testable under bare Node, `/fs` gained a minimal `@internal defaults.loadLegacyFs` test seam mirroring the existing `/git` seam.

### 7. Scope diagnostic redaction to each Git operation

The base Expo filesystem client stores no credentials. Its `withDiagnosticSecrets(secrets)` method returns a lightweight client sharing the same LegacyFS and path closures, with those values redacted from error messages and paths. The default traced HTTP client exposes the same seam for URLs and bounded response previews.

`git-isomorphic` detects these optional structural seams and creates a fresh scoped filesystem/HTTP pair for every credential-bearing operation. The credentials therefore remain caller-owned and transient to that operation; no mutable global secret is shared by concurrent operations and no credential vault or application logger is introduced. Custom clients without the seam retain their existing behavior and own their diagnostics contract.

## Risks / Trade-offs

- [LegacyFS behavior and types vary by Expo SDK] → Keep the SDK 58 peer range explicit, test against structural fakes and require the on-device gate before adapter deletion.
- [Default HTTP/Expo imports can leak into the pure root] → Separate tsup entries and inspect both source imports and built entry points in the package gate.
- [Nullable worktree reads can hide permission failures] → Preserve the characterized `null` contract in this extraction; any observability change requires a separate behavior change.
- [Metro may dedupe Expo or buffer dependencies differently] → Inspect the packed manifest and prove the composed app in the lot-2 APK build rather than assuming Node success is sufficient.
- [Workspace versions can leak into published metadata] → Inspect normalized `git-core`/`git-isomorphic` versions and peer ranges in the tarball before publication.

## Migration Plan

1. Implement against the local corrected `git-core` and local `git-isomorphic`; leave Inku Kami and its current adapter unchanged as rollback.
2. Run pure, filesystem, composition and real local-remote integration tests, then the full package gate and strict OpenSpec validation.
3. Inspect the `0.1.0` tarball and stop for separate publication approval.
4. Publish in dependency order only after approval; integrate all three packages locally in Inku Kami before registry pinning.
5. Require the full app gate, APK build and manual clone/sync device smoke test before deleting the old adapter or archiving the integration.
