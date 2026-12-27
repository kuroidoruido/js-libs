# Proposal

## Why

Inku Kami's isomorphic-git primitives are currently coupled to Angular, Expo paths, application logging and app-owned error modules. Extracting them into a reusable package will allow the Expo adapter and other consumers to share the same tested Git port without inheriting application runtimes.

## What Changes

- Create `@anthonypena/git-isomorphic` in version `0.1.0` with ESM exports, local OpenSpec, README, strict TypeScript tooling and tests.
- Extract the isomorphic-git primitive factory implementing the `@anthonypena/git-core` `GitPort`, plus the generic worktree listing and path-filtered history primitives used by the app port.
- Inject filesystem, HTTP client, `dir`, `gitdir`, default remote name and diagnostics; honor per-call remote overrides and never hardcode Inku Kami paths, identity or logging.
- Move raw transport error mapping into the package while preserving structured causes needed by `git-core` remote-advance retry classification.
- Provide an injectable traced HTTP wrapper that emits structured diagnostics without application loggers or credential values.
- Port the mocked characterization tests and add real Node integration tests with a temporary filesystem and test remote for clone, fetch, push, rebase and conflict behavior.

## Capabilities

### New Capabilities

- `isomorphic-git-port`: framework-independent isomorphic-git primitives, error mapping, generic history/worktree operations and HTTP diagnostics.

### Modified Capabilities

None.

## Impact

- Adds a new package under `js-libs/libs/git-isomorphic` and its workspace lockfile metadata.
- Depends on `@anthonypena/git-core` and `isomorphic-git`; it must not depend on Angular, Expo, React Native or Inku Kami modules.
- Supplies the primitive layer consumed by `@anthonypena/git-expo` and the later Inku Kami integration change.
- Does not include Expo filesystem/path extraction, application wiring, npm publication or native builds; publication remains separately approved.
