# Proposal

## Why

A divergent pull-rebase could move the local branch to the remote tip before replaying local commits, making the pre-pull commit disappear from that branch after a failure. Detached replay protects the branch, but an interrupted attempt can leave HEAD detached; without a commit-and-sync branch guard, subsequent work can be committed off-branch and omitted from the push with false success.

## What Changes

- Preserve the pre-pull local tip throughout a divergent replay and restore its branch and checked-out worktree when replay fails, including after a partial replay.
- Guard recovery so a branch tip independently advanced after the replay is not overwritten.
- Preserve the original failure outcome and emit redacted diagnostics when recovery is skipped or fails.
- **BREAKING**: `commitAndSync` now verifies the current branch before staging and returns `conflict` with `commitCompleted: false` on a detached or different HEAD without staging, committing, or synchronizing; standalone `commitChanges` is unchanged.
- Add permanent regression gates for replay failures, finalization, independent tips, and interrupted-replay branch mismatches.
- Keep public method signatures and successful matching-branch, fast-forward, and rebase behavior unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `git-workflows`: add failure-recovery guarantees for divergent pull-rebase and branch-attachment protection for commit-and-sync while retaining the existing success and error-classification contracts.

## Impact

- Affected code: `src/sync.ts`, `src/commit.ts`, their unit fixtures/tests, and README examples in `@anthonypena/git-core`.
- Coordinated behavior: the companion `fix-divergent-rebase-data-loss` change in `@anthonypena/git-isomorphic` removes the deterministic missing-committer failure and updates real Node integration expectations.
- Downstream: `@anthonypena/git-expo` and Inku Kami inherit the safer workflow through existing port delegation; a companion Expo change aligns its composed Node integration gates and README. No signature, dependency, or storage-format migration is required, but callers must handle the new detached/wrong-branch conflict and perform explicit recovery.
