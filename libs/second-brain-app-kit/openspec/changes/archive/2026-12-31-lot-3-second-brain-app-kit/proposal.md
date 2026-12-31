# Proposal

## Why

Inku Kami currently owns its configuration, document and repository composition directly. Lot 3 introduces the reusable application kernel without migrating production data or moving PAL business rules into a generic package.

## What Changes

- Create the experimental `@anthonypena/second-brain-app-kit` package in version `0.1.0`, with local OpenSpec artifacts, public documentation and tests delivered during apply.
- Define pure application ports for configuration and Markdown documents, plus a UI-independent `SettingsSection` descriptor.
- Add a versioned canonical configuration codec with `version: 1`, explicit repository/project references, opaque credential envelopes and unknown-field preservation.
- Add a repository/project registry and repository factory keyed by repository identifier, using `git-core` workflows and the `git-expo` adapter selected for this lot.
- Keep PAL parsing, PAL editing, application preferences, credential cryptography, production migration and UI rendering outside this package.

## Capabilities

### New Capabilities

- `app-contracts`: pure configuration/document ports and UI-independent settings descriptors.
- `config-codec`: canonical version-1 configuration parsing, serialization, references and preservation rules.
- `repository-registry`: repository/project registration, lookup and per-repository factory behavior.

### Modified Capabilities

None. This is a new package with no existing main specs.

## Impact

- Adds a new ESM package under `js-libs/libs/second-brain-app-kit`; implementation, package metadata, README and tests are apply-phase deliverables.
- Adds runtime dependencies on `@anthonypena/git-core` and `@anthonypena/git-expo`; internal `@anthonypena/*` imports remain external in builds.
- Keeps both public entry points free of Angular and PAL/business-format imports. Expo composition is isolated behind an explicit entry point so the contracts and codec remain testable in plain Node.
- Requires a separate `lot-3-app-kit-integration` change in Inku Kami for `src/formats/pal-config.ts`, `src/formats/pal-document.ts` and `src/app-definition.ts`.
- Does not switch Inku Kami production configuration, implement credential encryption, publish to npm or create a commit.
