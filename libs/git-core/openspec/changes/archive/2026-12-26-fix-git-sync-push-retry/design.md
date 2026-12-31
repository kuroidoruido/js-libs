# Design

## Context

`src/sync.ts` currently delegates one pull-rebase and one push, while `src/errors.ts` limits `PushError` to `auth | network`. The current Inku Kami adapter preserves raw errors as `GitError.cause`; isomorphic-git exposes remote-advance rejections structurally as `PushRejectedError` with `data.reason = 'not-fast-forward'` and as failed ref updates inside `GitPushError.data.result.refs`.

See `proposal.md` for motivation and `specs/git-workflows/spec.md` for the required observable behavior.

## Goals / Non-Goals

**Goals:**

- Keep canonical retry ownership in `git-core`, with at most two push attempts and only for a remote-advance rejection.
- Classify transport failures without adding an isomorphic-git runtime dependency to `git-core`.
- Preserve diagnostics redaction, remote-tracking updates and `commitCompleted` semantics.

**Non-Goals:**

- No retry for authentication, offline/DNS or other ordinary network failures.
- No force push, retry loop, adapter extraction or native validation.
- No npm publication without separate explicit approval.

## Decisions

### 1. Classify remote-advance rejection at the port boundary

Add a push-error mapper in `src/errors.ts` and extend `PushError` with `conflict`. It SHALL recognize:

- `PushRejectedError` only when `data.reason` is `not-fast-forward` (not `tag-exists`);
- failed refs in `GitPushError.data.result.refs` whose error text identifies a non-fast-forward/remote-advance rejection;
- a conservative message fallback for `non-fast-forward`, `not a simple fast-forward`, `fetch first`, `remote contains work` or equivalent remote-advance wording, including text preserved on `GitError` and its `cause`.

Authentication mapping remains explicit, and all other failures remain `network`. This keeps transport independence while avoiding retries for tag rejection, offline failures or unknown errors.

**Alternatives considered:** retrying every non-auth failure was rejected because it misclassifies offline behavior and adds unnecessary network attempts. Moving classification into each adapter was rejected because canonical retry behavior would then vary by consumer.

### 2. Put the single retry in `syncRepository`

Keep `pullRebase` and `push` as single-operation primitives. `syncRepository` SHALL:

1. run the initial pull-rebase and return immediately on failure;
2. run the first push and return immediately on success, `auth` or `network`;
3. on first-push `conflict`, run exactly one more pull-rebase;
4. return a retry pull failure without pushing, otherwise run exactly one second push;
5. return the second push result, or the retry pull result on success.

The returned success result therefore describes the latest completed pull-rebase. Existing per-operation diagnostics remain the evidence for both attempts; no credential values may be added.

**Alternatives considered:** implementing retry in Inku Kami was rejected to avoid reversing the lot-1 delegation boundary. A generic retry loop was rejected because the contract permits exactly one retry.

### 3. Reuse `conflict` rather than adding another public error kind

`SyncOutcome` already includes the pull-side `conflict` kind. Extending `PushError` with the same kind lets consumers present the required real-conflict alert without a parallel rejection taxonomy.

**Alternative considered:** a distinct `rejected` kind would distinguish the first rejection more explicitly but would require additional consumer mappings and would not match the existing application contract.

### 4. Prepare a patch release and coordinate consumers

Prepare version `0.1.1`, update README API/behavior documentation and run the full package gate plus tarball inspection. Stop before npm publication. The coordinated Inku Kami change will pin the published version only after approval, remove the duplicate `InitUsername` retry and update its specs, tests and docs.

## Risks / Trade-offs

- [Some servers word remote-advance rejections differently] → Prefer structural error codes/data and conservative message fixtures; unknown wording remains `network` rather than triggering an unsafe retry. Real-adapter integration coverage remains a lot-2 gate.
- [A second rejection leaves the user with a conflict after local rebase work] → Stop after the second rejection, return `conflict`, and never force or loop; the user can resolve and explicitly retry later.
- [Adding `conflict` to `PushError` affects exhaustive consumer mappings] → Update Inku Kami in the coordinated change and run its full typecheck/test gate before archive.
- [Rolling back only the package would remove retry while the app assumes it] → Roll back the coordinated consumer change as well, or retain the previous app-side retry until a corrected package is available.

## Migration Plan

1. Implement and validate `git-core` locally as `0.1.1`, including structural rejection fixtures, retry/conflict scenarios and commit-and-sync non-duplication coverage.
2. Inspect the packed artifact and obtain separate approval before publishing `0.1.1`.
3. Apply the coordinated Inku Kami integration against the published package with a clean `npm ci` and full application gate.
4. For rollback, restore the paired consumer/package versions together; do not combine the revised Inku Kami flow with `git-core@0.1.0`.
