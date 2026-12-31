# Design

## Context

See `proposal.md` for the stale composed-port gates. `src/git.ts` already delegates `cherryPick` and every other Git primitive to `git-isomorphic`; the behavioral fixes therefore require no Expo implementation change. The Node-backed LegacyFS integration suite nevertheless configures `user.name`/`user.email` and manually restores the local OID after a conflict, encoding the old behavior.

## Goals / Non-Goals

**Goals:**

- Prove the composed port inherits no-configuration replay and automatic local-tip restoration.
- Keep those proofs as permanent pure-Node integration tests and align the README.

**Non-Goals:**

- Modifying the delegation implementation, public factories, dependencies, or credential boundaries.
- Duplicating core/isomorphic workflow requirements in an Expo spec delta.
- emulator/device validation, scheduling changes, publishing, or archiving.

## Decisions

### Test-only composed behavior alignment

Remove the `configureRepoUser` call and then-unused helper from the integration fixture. Keep the clean divergent test as the no-configuration replay gate. Change the conflict test to assert the original `localOid`, local branch history, clean worktree, and local file contents immediately after `pullRebase`; delete the manual `writeRef`/`checkout` recovery block. The existing delegation unit tests remain unchanged and continue to pin call forwarding.

### Spec ownership and verification order

Keep `skip_specs: true`: the composed package's existing delegation contract is unchanged, while the companion specs own replay identity and recovery behavior. Apply core first, isomorphic-git second, and Expo last so workspace builds resolve the updated dependencies. Run the focused divergent integration file and then the full Expo `test`, `typecheck`, `lint`, and `pretty` scripts; these tests use the Node-backed Expo filesystem fake and need no emulator or device.

## Risks / Trade-offs

- [Stale workspace builds could make the Expo suite exercise old dependencies] → Build/test core and isomorphic-git before the Expo gates and investigate any unexpected old behavior rather than weakening assertions.
- [Removing the shared test helper could affect another suite] → Search all Expo source references and run the full package suite; current investigation finds only the divergent setup using it.
- [No-config fallback could be masked by global developer Git config] → The fixture uses isolated temporary repository config and the isomorphic unit tests pin the exact fallback arguments.

## Migration Plan

No public or persisted-data migration is required. Deploy the three companion changes together and roll them back together if needed. Archive, publish, app release, and device testing remain separate explicitly authorized workflows.
