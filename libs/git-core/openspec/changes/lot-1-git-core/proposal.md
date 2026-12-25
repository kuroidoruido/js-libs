# Proposal

## Why

Inku Kami's reusable Git orchestration is currently coupled to Angular injection, signals, application-specific connection storage and logging. Extracting the already-characterized behavior into a small TypeScript package will make it reusable without pulling a mobile or Angular runtime into consumers.

## What Changes

- Create the experimental `@anthonypena/git-core` package in version `0.1.0`, with its own OpenSpec setup, public API documentation and tests.
- Extract framework-independent Git contracts, error/outcome types, clone, pull-rebase, push and root-scoped commit workflows. Dependencies, paths, remote name, repository identity and logging namespace SHALL be supplied explicitly.
- Extract local-first write scheduling with injectable timing and callbacks, without Angular decorators, injection or signals.
- Preserve the current behavior, including one pull-rebase followed by one push without an automatic push retry. The existing Inku Kami spec/code retry discrepancy is documented for a separate corrective change.
- Keep `ConnectionInfo`, secure storage, PAL rules, refresh notifications and the current isomorphic-git adapter outside this package.

## Capabilities

### New Capabilities

- `git-workflows`: framework-independent Git contracts and clone, synchronization and commit behavior.
- `write-scheduler`: independent local-first commit/push scheduling, pending-batch recovery and flush behavior.

### Modified Capabilities

None.

## Impact

- Adds a new ESM package under `js-libs/libs/git-core`; its implementation, package metadata, README and tests are delivered during apply.
- Uses no Angular, Expo, React Native or isomorphic-git runtime dependency and no internal `js-libs` runtime dependency.
- Inku Kami consumption and adapter preservation are planned separately in `lot-1-git-core-integration`.
- Adapter extraction is deferred to lot 2. This change does not execute npm publication or a native build; final Inku Kami archive is gated on separately approved `0.1.0` publication and a clean `npm ci`. No behavior-changing push retry is included.
