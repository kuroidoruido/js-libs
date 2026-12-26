# Proposal

## Why

The canonical sync contract requires one retry after a push rejected because the remote advanced, but `syncRepository` currently stops after the first push failure. This discrepancy forced Inku Kami to keep a separate retry implementation in `InitUsername` and leaves the canonical flow inconsistent with its documented behavior.

## What Changes

- Modify the canonical sync flow to perform an initial pull-rebase and push, then exactly one additional pull-rebase and push only when the first push is rejected because the remote advanced.
- Return `auth` and ordinary network failures immediately without an automatic retry; preserve local commits for a later flush or startup synchronization.
- Extend push and sync failure reporting with `conflict` when the retry pull-rebase conflicts or the second push is still rejected because the remote advanced.
- Preserve successful pull results, remote-tracking ref updates, credential redaction and commit-completion reporting.
- Prepare the package as version `0.1.1`; npm publication and the coordinated Inku Kami dependency update remain separate, explicitly approved steps.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `git-workflows`: change the `Push and sync behavior` and `Port-boundary error mapping` requirements for remote-advance retry and conflict reporting.

## Impact

- Affects `src/sync.ts`, `src/errors.ts`, their colocated tests, commit-and-sync coverage, the README and package metadata.
- Updates the public `PushError` and sync outcome behavior consumed by Inku Kami.
- Requires a coordinated Inku Kami change to consume the corrected package, remove its duplicate local retry and update application specs, tests and documentation.
- Does not include npm publication, native builds or adapter extraction.
