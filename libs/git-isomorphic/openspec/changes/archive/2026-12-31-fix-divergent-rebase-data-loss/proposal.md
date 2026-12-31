# Proposal

## Why

The isomorphic-git port calls cherry-pick without a committer, which fails with `MissingNameError` when the repository has no `user.name`, as in Inku Kami. Existing integration tests hide this failure by configuring a repository user, allowing the core workflow to move the branch to the remote tip and lose the local commit from that branch.

## What Changes

- When repository `user.name` is absent, supply the replayed commit's committer name and email as the cherry-pick committer fallback; an explicitly configured email still takes precedence.
- Leave committer resolution unchanged when repository `user.name` is configured, and supply only name/email in the fallback so the replay receives a fresh timestamp.
- Remove the artificial repository-user setup from the real Node divergent integration suite and add permanent unit/integration coverage for missing and explicit identities.
- Keep the `GitPort` API and Expo delegation unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `isomorphic-git-port`: add a committer-identity fallback for replay and require real divergent interoperability without repository user configuration.

## Impact

- Affected code: `src/port.ts`, mocked port tests, and Node integration fixtures/tests in `@anthonypena/git-isomorphic`.
- Coordinated behavior: the companion `fix-divergent-rebase-data-loss` change in `@anthonypena/git-core` restores the pre-pull branch after any remaining replay failure or conflict.
- Downstream: `@anthonypena/git-expo` inherits the fix through delegation; its companion change aligns composed Node integration tests and documentation without changing the delegation implementation. No public API, dependency, or persistence migration is required.
