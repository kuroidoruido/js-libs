# Tasks

## 1. Detached replay and guarded recovery

- [x] 1.1 Replace the premature branch write with detached-HEAD replay and guarded finalization in `src/sync.ts`; rework the stateful fake to track branch OID, HEAD OID, and attachment separately, then verify `pnpm exec vitest run src/sync.spec.ts` passes for oldest-first success and first/partial failure with the branch ref remaining at `localOid` until finalization.
- [x] 1.2 Add fault-injection gates for initial checkout failure, a pick advancing HEAD before throwing, final ref-write/checkout failure, independent branch advancement during replay/finalization, and recovery failure; verify the focused `src/sync.spec.ts` run passes with local restoration, no independent-tip overwrite, original-error precedence, and credential-redacted diagnostics.

## 2. Documentation and package gates

- [x] 2.1 Update the `pullRebase` README and GitPort primitive documentation with branch-neutral replay, detached checkout expectations, guarded finalization/recovery, and independent-tip protection; verify the text matches the revised delta spec and `pnpm pretty` passes.
- [x] 2.2 Run `pnpm test && pnpm typecheck && pnpm lint && pnpm pretty` from `libs/git-core`; verify every unit/Node smoke, build, type, lint, and formatting gate passes without changing unrelated files.

## 3. Interrupted-replay branch guard

- [x] 3.1 Add the `currentBranch` guard before `commitChangesWithSecrets` in `src/commit.ts` and default fixtures to `currentBranch: 'main'`; add detached, wrong-branch, branch-check failure, and matching-branch tests, then verify `pnpm exec vitest run src/commit.spec.ts` passes with no statusMatrix/stage/commit/fetch/push on guard failures and unchanged standalone `commitChanges` tests.
- [x] 3.2 Update commit-and-sync README examples with `currentBranch: async () => 'main'` and document detached/wrong-branch conflict, explicit recovery, and unchanged standalone commits; verify the README examples in `src/commit.spec.ts` and `src/sync.spec.ts` plus `pnpm pretty` pass.
- [x] 3.3 Run `pnpm test && pnpm typecheck && pnpm lint && pnpm pretty` from `libs/git-core` after the branch guard; verify every unit/Node smoke, build, type, lint, and formatting gate passes without changing unrelated files.
