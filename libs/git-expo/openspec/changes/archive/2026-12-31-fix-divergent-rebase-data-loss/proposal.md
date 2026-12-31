# Proposal

## Why

The composed Expo integration suite configures a repository user and expects a failed divergent replay to leave the branch on the remote tip. The companion core and isomorphic-git fixes remove that setup requirement and automatically restore the pre-pull local branch, so these tests would otherwise mask the repaired path or fail against the new safety contract.

## What Changes

- Remove artificial repository-user configuration from the composed Node integration setup and make clean divergent replay a no-configuration delegation gate.
- Update conflict integration expectations to require automatic restoration of the pre-pull local tip and worktree, without manual ref restoration.
- Update integration documentation to describe identity fallback and automatic recovery.
- Keep the Expo delegation implementation and every public API unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This change opts out of deltas with `skip_specs: true`: Expo owns only delegation, while the changed workflow and identity requirements belong to the companion `git-workflows` and `isomorphic-git-port` specs.

## Impact

- Affected files: `src/integration/divergent.spec.ts`, `src/integration/expo-test-repo.ts`, and `README.md` in `@anthonypena/git-expo`.
- Dependencies: apply after the companion changes in `@anthonypena/git-core` and `@anthonypena/git-isomorphic` so integration tests exercise the updated workflow and port.
- No delegation-source, dependency, public-contract, persistence, emulator, or device changes are required.
