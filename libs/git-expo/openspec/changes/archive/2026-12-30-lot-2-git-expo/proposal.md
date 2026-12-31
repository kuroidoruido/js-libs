# Proposal

## Why

The Expo filesystem and path helpers are currently tied to module-level `documentDirectory` reads, an application logger, hardcoded Inku Kami paths and a singleton shared with the Git adapter. Extracting them will make the Expo boundary reusable while allowing pure helpers and filesystem behavior to be tested under plain Node.

## What Changes

- Create `@anthonypena/git-expo` in version `0.1.0` with local OpenSpec, README, strict tooling, a pure root entry point and explicit Expo-dependent subpath exports.
- Extract URI/path, parent-directory, filesystem-error and stats helpers; replace module-level path constants with a factory accepting `documentDirectory` and application repository identity.
- Extract the Expo legacy filesystem client with injectable Expo API and diagnostics, explicit `Buffer` imports and no application logger or singleton.
- Move sandbox reset and worktree file/directory operations into a composed Git-port factory built on `@anthonypena/git-core` and `@anthonypena/git-isomorphic`.
- Preserve encoded/double-encoded URI handling, UTF-8/base64 filesystem behavior, idempotent deletion, parent creation, stats mapping and unsupported-symlink behavior.
- Port the existing tests to plain Node using pure functions and injected fake Expo APIs, without module-level Expo mocks; add composition tests against the structural `git-isomorphic` port.

## Capabilities

### New Capabilities

- `expo-fs-adapter`: pure path/error/stats helpers and the injectable Expo legacy filesystem client.
- `expo-git-composition`: parameterized sandbox/worktree operations and the composed Expo Git port.

### Modified Capabilities

None.

## Impact

- Adds a new package under `js-libs/libs/git-expo` and workspace lockfile metadata.
- Depends on `@anthonypena/git-core`, `@anthonypena/git-isomorphic`, `buffer` and `isomorphic-git` for the default Smart HTTP web client; `expo-file-system` remains an Expo peer dependency rather than an application bundle duplicate.
- Keeps `ConnectionInfo`, SecureStore, credential keys, application logging, Angular wiring and PAL workflows outside the package.
- Does not include Inku Kami wiring, npm publication or native device validation; those remain in the separately gated integration change.
