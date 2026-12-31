# Design

## Context

See `proposal.md` for the reproduced data loss. Independent review of the first implementation found two remaining paths: the initial branch write/checkout sat outside the recovery guard, and a cherry-pick could advance a ref before a worktree/index failure made the core mistake that tip for an independent writer. The existing generic `checkout(ref)` and `cherryPick(oid)` primitives are sufficient; no signature change or new port method is needed. Follow-up review then found that an interrupted detached replay can persist: `commitAndSync` previously committed before checking the branch, allowing new work to be committed off-branch and omitted from the push with false success.

## Goals / Non-Goals

**Goals:**

- Keep the local branch ref at `localOid` until every local-only commit has replayed successfully.
- Restore the branch and worktree after initial-checkout, replay, partial-replay, and finalization failures.
- Avoid overwriting an independently advanced branch tip and preserve the original failure outcome.
- Prevent commit-and-sync from creating or pushing off-branch commits after an interrupted replay.

**Non-Goals:**

- Serializing `WriteScheduler`, `commitNow`, `pushNow`, and `flush`, or redesigning concurrent HEAD writers.
- Changing forced-checkout handling of uncommitted worktree changes, adding conflict resolution, or changing public method signatures.
- Automatically reattaching HEAD or discarding detached commits during commit-and-sync.
- Claiming atomic compare-and-swap behavior or reclassifying the pre-existing `CherryPick*Error` outcomes tracked separately as F3.

## Decisions

### Detached-HEAD replay with guarded finalization

Capture `localOid`, `remoteOid`, and `toReplay` before moving anything. Then, inside one guarded region:

1. Call `checkout(remoteOid)`. The generic ref primitive detaches `HEAD` at the remote tip while `refs/heads/<branch>` remains at `localOid`.
2. Replay local-only commits oldest first. On the detached HEAD, cherry-pick advances only the temporary HEAD, never the local branch ref.
3. Resolve `HEAD` as `rebasedOid`, then resolve the branch ref. If it no longer equals `localOid`, throw a conflict before finalization; an independent branch advance is never overwritten.
4. Set `finalizationStarted` immediately before writing `rebasedOid` to the branch ref with `force: true`, then check out the branch to attach HEAD and update the worktree.

Keep `rebasedOid` and `finalizationStarted` outside the guarded region for recovery. This removes the old premature `writeRef(branchRef, remoteOid)` entirely.

### Failure recovery

On any error in the guarded region, resolve the current branch ref:

- When it equals `localOid`, no branch restoration write is needed; check out the branch to restore its worktree.
- When `finalizationStarted` is true and the current ref equals `rebasedOid`, only finalization can have moved the branch to that known tip; write `localOid` with `force: true` and check out the branch.
- Otherwise, skip restoration and emit a diagnostic so an independent tip and its worktree are not overwritten.

Recovery skip or failure emits through `emitDiagnostic` with the workflow's credential secrets, then the original error is rethrown for the existing outcome mapper. A recovery error never replaces the root-cause error.

This covers both review findings: initial checkout failure occurs before any branch write, and a pick that advances detached HEAD before failing still leaves the branch at `localOid`. Finalization is distinguishable because its target OID and start flag are known.

### Commit-and-sync branch attachment guard

At the start of `commitAndSync`, before `commitChangesWithSecrets` or `statusMatrix`, read `currentBranch()` once:

- If the read throws, emit a credential-redacted diagnostic and return the mapped error with `commitCompleted: false`; do not stage, commit, or synchronize.
- If the result is `null` or differs from `options.branch`, emit a redacted diagnostic with the expected and actual branch and return `conflict` with `commitCompleted: false`; do not stage, commit, synchronize, or modify refs/worktree.
- Only a matching branch continues through the existing commit-and-sync path.

Standalone `commitChanges` does not use this guard and retains its root-scoped behavior. No automatic checkout or reattachment is attempted: detached commits may contain user work, and a clean status matrix cannot prove those commits are disposable. Recovery therefore remains an explicit caller decision.

### Alternatives considered

The previous in-place branch move was rejected because it exposed F1/F2. Moving `noUpdateBranch` finalization into the isomorphic port was rejected because it duplicates workflow logic and strengthens the port contract unnecessarily. A temporary branch/ref strategy was rejected because ref deletion would require new port semantics. Unconditional restoration remains rejected because it can erase an independent commit. Automatic post-crash reattachment was rejected because it can discard detached commits or dirty work without proving they are safe to remove.

### Regression strategy

Use a stateful fake with separate branch OID, HEAD OID, and attachment state. Inject failures for initial checkout, a pick that advances HEAD before throwing, partial replay, final ref write, final checkout, independent branch advancement, and recovery itself; assert OID state, original outcomes, and credential-redacted diagnostics. Add commit tests for detached HEAD, wrong branch, branch-check failure, and matching branch, asserting no status/stage/commit/fetch/push on guard failures and unchanged standalone commits. Default fixtures and README examples to `currentBranch: 'main'`. Run the real isomorphic-git and composed Expo divergent suites against the revised core, then all package gates.

## Risks / Trade-offs

- [A writer can change the branch between the finalization read and forced write] → The check/write is guarded, not atomic compare-and-swap; operation serialization remains a separate change if reproduced.
- [A concurrent writer can move detached HEAD during replay] → Only independent branch-tip protection is claimed; concurrent HEAD/writer serialization is explicitly out of scope.
- [Recovery I/O itself fails] → The original outcome and a redacted recovery diagnostic are preserved; the workflow never reports false success, but worktree consistency cannot be guaranteed during persistent I/O failure.
- [Fail-fast requires explicit crash recovery] → Detached refs and worktree are preserved and false success is prevented, but the caller must choose when and how to check out or recover them; no automatic data-discarding recovery is claimed.
- [A custom port lacks detached checkout/cherry-pick semantics] → Verify the existing generic primitive against that port before deployment; isomorphic-git and Expo are covered by real Node gates, with no silent fallback.
- [Forced checkout can overwrite uncommitted changes] → Existing behavior is unchanged and out of scope; the reproduced application case concerns a completed local commit.

## Migration Plan

No signature or persisted-data migration is required. **Behavior change:** `commitAndSync` on a detached or different branch now returns `conflict` with `commitCompleted: false` instead of attempting an off-branch commit; standalone `commitChanges` is unchanged. Callers must handle that conflict and explicitly recover the detached state. Deploy the revised core with the existing isomorphic-git/Expo ports after their real divergent suites pass. Roll back by reverting the companion changes; archive, publish, app release, and F3 error reclassification remain separate authorized workflows.
