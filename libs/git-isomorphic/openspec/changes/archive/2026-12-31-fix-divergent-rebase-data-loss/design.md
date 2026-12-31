# Design

## Context

See `proposal.md` for the reproduced failure. `IsomorphicGitPortImpl.cherryPick` currently omits `committer`; isomorphic-git then requires repository `user.name`. The application does not configure it, while the integration helper currently does. The existing `op` wrapper already provides scoped filesystem clients, error conversion, and credential-redacted diagnostics.

## Goals / Non-Goals

**Goals:**

- Make replay succeed without repository user configuration.
- Preserve explicit repository identity and generate a fresh committer timestamp.
- Turn the real no-configuration reproduction into a permanent Node integration gate.

**Non-Goals:**

- Changing `GitPort.cherryPick`, adding author/committer parameters through core or Expo, or modifying global Git configuration.
- Changing original authorship, adding merge drivers, or modifying the `git-expo` delegation implementation.
- Addressing scheduler concurrency or publishing/release steps.

## Decisions

### Conditional committer fallback inside the existing operation

Within the existing `op('git.cherryPick', ...)` boundary and using its scoped `fs`:

1. Read `user.name` with `getConfig` using `dir` and `gitdir`.
2. If it is not `undefined`, call `cherryPick` with the current arguments and no explicit committer, preserving transport resolution of the configured identity.
3. If it is `undefined`, read the original commit with `readCommit` and read `user.email`. Call `cherryPick` with `committer: { name: original.committer.name, email: configuredEmail ?? original.committer.email }`.
4. Pass no original `timestamp` or `timezoneOffset`, so isomorphic-git generates fresh replay metadata. Use an undefined check rather than truthiness so explicit empty values are not accidentally treated as absent.

Always overriding with the original committer was rejected because it would defeat explicit configuration. Requiring every consumer to configure a user was rejected because Inku Kami does not. Extending the public port was rejected because the transport already accepts the required fallback directly.

### Permanent test coverage

Extend the mocked port suite with `getConfig` and `readCommit` cases for absent identity, email-only configuration, and explicit-name precedence; assert that fallback passes only name/email. Remove `configureRepoUser` from the Node divergent suite so its clean rebase test is the original regression gate. Update its conflict test to expect the companion core change's automatic pre-pull restoration rather than manually restoring the captured OID. The companion Expo change aligns the equivalent composed-port gates and documentation without changing its delegation implementation.

## Risks / Trade-offs

- [The original committer may differ from the current user] → The fallback applies only when repository `user.name` is absent; explicit configuration remains authoritative.
- [Additional config/commit reads add I/O] → They occur only inside replay, and the original commit read is avoided when `user.name` is already configured.
- [Undefined and empty configuration could be conflated] → Use `=== undefined` and `??`, with unit cases pinning the distinction.
- [Integration expectations depend on the companion core rollback] → Apply and verify the core change before the isomorphic-git integration-expectation tasks.

## Migration Plan

No API or persisted-data migration is required. Apply and verify core first, isomorphic-git second, and the Expo test/documentation alignment last; validate both Node integration suites plus Expo delegation tests. Roll back by reverting all three changes; publishing, app release, archiving, and device validation are separate authorized workflows.
