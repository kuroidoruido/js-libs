# git-workflows Specification

## Purpose

Defines the reusable, framework-independent Git contracts and workflows extracted from Inku Kami. It covers clone, pull-rebase, push, root-scoped commits and their observable outcomes without owning application connection storage or transport adapters.

## Requirements

### Requirement: Runtime independence

The package SHALL expose its Git contracts and workflows as plain TypeScript that runs without Angular, Expo, React Native or isomorphic-git.

#### Scenario: Plain Node consumer

- **WHEN** a Node consumer imports the package and supplies a fake Git port
- **THEN** the workflows execute without installing or importing any forbidden application or transport runtime

### Requirement: Explicit repository configuration

The package SHALL accept repository paths, remote name, root path, author identity and logging namespace from the caller instead of using Inku Kami defaults.

#### Scenario: Custom repository identity

- **WHEN** a caller supplies remote `upstream`, root `books`, an author and namespace `notes`
- **THEN** the workflows use those values in refs, file filtering, commits and diagnostics

### Requirement: Port-boundary error mapping

The package SHALL map port errors to stable workflow outcome kinds, including `conflict` for a push rejected because the remote advanced, while preserving an internal error detail when available.

#### Scenario: Authentication failure

- **WHEN** the port reports an authentication error during clone
- **THEN** the clone outcome reports `auth` rather than throwing a raw transport error

#### Scenario: Rebase conflict

- **WHEN** replaying a commit reports a conflict
- **THEN** the pull-rebase outcome reports `conflict`

#### Scenario: Unexpected clone failure

- **WHEN** clone catches an unexpected error with a message
- **THEN** the outcome reports `internal` with that message as detail

#### Scenario: Remote-advance push rejection

- **WHEN** the port reports a non-fast-forward push rejection because the remote advanced
- **THEN** the push outcome reports `conflict` rather than `auth` or ordinary `network`

#### Scenario: Ordinary push network failure

- **WHEN** the port reports an offline, DNS or other ordinary transport failure during push
- **THEN** the push outcome reports `network` rather than `conflict`

### Requirement: Default-branch clone

The package SHALL discover the default branch from the remote HEAD advertisement, reject an empty repository, and perform a full single-branch clone through explicit port primitives.

#### Scenario: Non-main default branch

- **WHEN** the advertised HEAD oid matches `refs/heads/trunk`
- **THEN** clone selects `trunk` and executes init, addRemote, fetch without tags, ref writes and checkout for that branch

#### Scenario: Default-branch fallbacks

- **WHEN** no advertised branch matches the HEAD oid
- **THEN** clone prefers `main`, then `master`, then the first advertised branch

#### Scenario: Empty repository

- **WHEN** the remote advertises no branch
- **THEN** clone returns `not-found` with the empty-repository detail before initializing a repository

### Requirement: Pull-rebase behavior

The package SHALL report up-to-date, fast-forward and rebased outcomes, replay local-only commits oldest first, and surface conflicts.

#### Scenario: Remote ahead

- **WHEN** the merge base equals the local tip
- **THEN** pull-rebase moves the branch to the remote tip, checks it out and reports `fast-forward`

#### Scenario: Local ahead

- **WHEN** the merge base equals the remote tip
- **THEN** pull-rebase reports `up-to-date` without moving the branch

#### Scenario: Missing remote-tracking ref

- **WHEN** the remote-tracking ref is absent
- **THEN** pull-rebase resolves `FETCH_HEAD` as the remote tip

#### Scenario: Diverged branches

- **WHEN** local and remote tips have diverged
- **THEN** pull-rebase checks out the remote tip and replays only local-only commits oldest first before reporting `rebased`

### Requirement: Push and sync behavior

The package SHALL push the current branch, update its remote-tracking ref after success, and retry synchronization exactly once when a push is rejected because the remote advanced. Authentication and ordinary network failures SHALL NOT trigger an automatic retry.

#### Scenario: Successful sync

- **WHEN** pull-rebase and push succeed
- **THEN** sync returns the pull result and the remote-tracking ref equals the local tip

#### Scenario: Pull failure

- **WHEN** the initial pull-rebase fails
- **THEN** sync returns that failure without calling push

#### Scenario: Push rejected

- **WHEN** the first push after a successful pull-rebase is rejected because the remote advanced
- **THEN** sync performs exactly one more pull-rebase and one more push, then returns the retry pull result and updates the remote-tracking ref after success

#### Scenario: Retry pull-rebase conflict

- **WHEN** the pull-rebase following a remote-advance push rejection reports a conflict
- **THEN** sync returns `conflict` without attempting the second push

#### Scenario: Push rejected twice

- **WHEN** the second push is again rejected because the remote advanced
- **THEN** sync returns `conflict` without any further pull-rebase or push attempt

#### Scenario: Push authentication failure

- **WHEN** a push reports `auth`
- **THEN** sync returns `auth` without another pull-rebase or push attempt

#### Scenario: Ordinary push network failure

- **WHEN** a push reports an ordinary network failure
- **THEN** sync returns `network` without an automatic retry and leaves any local commit untouched for a later caller-driven sync

### Requirement: Root-scoped commit

The package SHALL stage and commit only changes at the caller's root path, including additions, deletions and already-staged changes, using the supplied message and author.

#### Scenario: Root path filtering

- **WHEN** changes exist inside `books`, outside it, and in the sibling prefix `bookshelf`
- **THEN** only the exact root and its descendants are staged and committed

#### Scenario: No changes under root

- **WHEN** no status row under the root differs
- **THEN** the outcome reports `committed: false` without staging or committing

#### Scenario: Repository-root commit

- **WHEN** the supplied root path is empty
- **THEN** changes anywhere in the repository are eligible for the commit

### Requirement: Commit completion reporting

The package SHALL distinguish a failed commit phase from a completed commit or no-op followed by a synchronization failure.

#### Scenario: Commit phase fails

- **WHEN** the commit phase fails
- **THEN** the outcome reports `commitCompleted: false` and does not start synchronization

#### Scenario: Sync fails after commit phase

- **WHEN** synchronization fails after a commit or a no-op
- **THEN** the outcome reports `commitCompleted: true` without repeating the commit phase

### Requirement: Credential confidentiality

The package SHALL accept credentials through explicit caller input and SHALL NOT emit or persist either username or password in canonical, URI-component, URI, legacy, double-URI-component, standard form-encoded, double standard form, lowercase-percent variants of those forms, or UTF-8/latin1 representations within diagnostic free-text values, including scope and namespace. Fixed schema enums and object keys are excluded from free-text matching. Presence flags SHALL contain only booleans.

#### Scenario: Diagnostics contain no token

- **WHEN** clone or synchronization runs with credentials and diagnostic observer
- **THEN** observed diagnostics contain no token value and at most a boolean token-presence flag

#### Scenario: Both credential fields are redacted in every workflow

- **WHEN** clone, pull-rebase, push, sync, or commit-and-sync emits messages, errors, URLs, or nested details containing the supplied username or password
- **THEN** neither canonical credential values nor any listed encoded representations appear in the observed diagnostics and the workflow outcome is unchanged

#### Scenario: Clone username detail uses a safe redaction marker

- **WHEN** clone emits its start diagnostic with a `repoUsername` detail and marking the supplied forms with `[redacted]` leaves no supplied form in the final text
- **THEN** the detail contains `[redacted]` rather than the supplied username or any listed encoded representation of it

#### Scenario: Redaction marker collision uses empty fallback

- **WHEN** marking `repoUsername` or another diagnostic value with `[redacted]` would retain, introduce, or recombine any supplied credential form, including username `red` with password `acted`
- **THEN** affected credential occurrences are removed without a marker, no supplied form remains in the observed diagnostics, and an affected `repoUsername` is empty

#### Scenario: Encoded credential representations are redacted

- **WHEN** diagnostic text contains a credential as a canonical value, a lowercase-percent variant of the canonical value, a URI component, a URI, a legacy component form, a legacy URI form, a double-URI-component value, a standard form-encoded value, a double standard form value, a lowercase-percent variant of any of those forms, or UTF-8 bytes decoded as latin1
- **THEN** every supplied representation is replaced before the diagnostic is observed

#### Scenario: Empty and malformed Unicode credentials are safe

- **WHEN** a credential is empty or contains a lone surrogate
- **THEN** empty values cause no over-redaction, the canonical non-empty value remains redacted, and diagnostic emission does not throw

#### Scenario: Free-text metadata collisions are redacted

- **WHEN** `scope` or `namespace` contains a supplied credential form
- **THEN** those free-text values use the safe marker or empty fallback, while fixed schema enums and object keys remain unchanged and excluded from matching

### Requirement: Credential redaction scope

Credential redaction SHALL cover every workflow that accepts credentials (clone, pull-rebase, push, sync and commit-and-sync). APIs that never receive credentials, such as commitChanges and WriteScheduler, SHALL stay outside the redaction scope and SHALL be documented as requiring callers not to place secrets in commit messages or namespaces.

#### Scenario: Credential-less APIs stay outside redaction scope

- **WHEN** `commitChanges` or `WriteScheduler` emits diagnostics without any credentials input
- **THEN** no credential redaction is performed because no credentials were supplied, and the public documentation states that callers must not place secrets in commit messages or namespaces

### Requirement: Credential redaction exclusions and raw details

Mixed-percent-case variants, partial case changes, inner-lowercase double forms, double `encodeURI` forms, hybrid serializations and other encodings such as Base64 and HTML entities SHALL be excluded from credential redaction, and the permanent gate SHALL pin every excluded family on the covered bases. Non-string detail values SHALL NOT bypass redaction when stringified. Raw clone failure `detail` SHALL be documented as requiring caller sanitization with the exported collision-safe helper.

#### Scenario: Excluded encodings stay out of scope

- **WHEN** diagnostic text contains a mixed-percent-case, partial case change, inner-lowercase double (mixed-case double variants coincide with the covered lowercase-double form), double-`encodeURI`, hybrid, Base64, HTML entity or arbitrarily encoded credential representation
- **THEN** the package makes no redaction guarantee for that representation and the permanent gate pins every excluded family on the covered bases for each fixture so widening coverage requires a spec change

#### Scenario: Non-string detail values cannot bypass redaction

- **WHEN** a diagnostic detail value is a bigint whose string form contains a supplied credential form
- **THEN** the stringified value is redacted like any other string, while plain numbers and booleans keep their type and are documented as non-credential vectors

#### Scenario: Raw clone failure detail is caller-sanitized

- **WHEN** clone fails with an unexpected error whose message contains a credential-bearing URL
- **THEN** the emitted diagnostics are redacted while the returned `detail` remains raw, and the public documentation requires callers to sanitize it with the exported collision-safe `redactDiagnosticText` helper before logging or persisting it

### Requirement: Local branch neutrality during replay

The package SHALL keep the local branch ref at its pre-pull tip until every local-only commit has replayed successfully.

#### Scenario: Initial remote checkout fails

- **WHEN** checking out the remote tip fails before replay starts
- **THEN** the local branch ref remains at its pre-pull tip and recovery restores the checked-out worktree

#### Scenario: Temporary replay HEAD advances before a failure

- **WHEN** a replayed pick advances the temporary replay HEAD and then reports a failure before branch finalization
- **THEN** the local branch ref remains at its pre-pull tip and recovery restores the checked-out worktree

### Requirement: Failed divergent replay restoration

The package SHALL restore the pre-pull local branch tip and checked-out worktree after a failed divergent replay when recovery is permitted.

#### Scenario: First replayed commit fails

- **WHEN** a divergent pull-rebase cannot replay its first local-only commit
- **THEN** the branch and checked-out worktree return to the pre-pull local tip instead of remaining on the remote tip

#### Scenario: Later replayed commit fails

- **WHEN** one or more local-only commits replay successfully and a later commit fails
- **THEN** the partial replay is rolled back and the branch and checked-out worktree return to the pre-pull local tip

#### Scenario: Branch finalization fails

- **WHEN** the rebased tip has been written to the local branch but attaching or checking out that branch fails
- **THEN** recovery restores the pre-pull local branch tip and checked-out worktree

### Requirement: Independent branch tip protection

The package SHALL NOT overwrite a local branch tip independently advanced before replay finalization or failure recovery.

#### Scenario: Branch advanced independently during replay

- **WHEN** the local branch ref changes independently before the rebased tip is finalized
- **THEN** the package reports a conflict and leaves the independent tip untouched

#### Scenario: Branch advanced independently before recovery

- **WHEN** an independent branch tip is observed during failure recovery
- **THEN** recovery leaves the independent tip and its worktree untouched

### Requirement: Replay recovery error reporting

The package SHALL preserve the original replay failure outcome when recovery is skipped or fails and SHALL emit a credential-redacted diagnostic describing the recovery problem.

#### Scenario: Recovery skipped

- **WHEN** an independent branch tip prevents restoration
- **THEN** the original failure outcome is returned and a redacted diagnostic reports that recovery was skipped

#### Scenario: Recovery operation fails

- **WHEN** restoring the local ref or checked-out worktree throws
- **THEN** the original failure outcome is returned and a redacted diagnostic reports the recovery failure

### Requirement: Commit-and-sync branch attachment

The package SHALL verify the current branch before staging or committing through commitAndSync. A detached or different branch SHALL return conflict with commitCompleted: false and no stage, commit, or sync; a branch-check failure SHALL return its mapped error with commitCompleted: false. Standalone commitChanges SHALL retain its existing behavior, and branch-check diagnostics SHALL use credential redaction.

#### Scenario: Detached HEAD after interrupted replay

- **WHEN** commitAndSync starts while currentBranch is null after an interrupted replay
- **THEN** it returns conflict with commitCompleted: false without staging, committing, synchronizing, or modifying the detached refs or worktree

#### Scenario: Different current branch

- **WHEN** currentBranch returns a name different from the caller's branch
- **THEN** it returns conflict with commitCompleted: false without staging, committing, or synchronizing

#### Scenario: Branch check fails

- **WHEN** reading the current branch throws
- **THEN** it returns the mapped error with commitCompleted: false without staging, committing, or synchronizing, and emits no credential value in diagnostics

#### Scenario: Matching current branch

- **WHEN** currentBranch equals the caller's branch
- **THEN** the existing staging, commit, and synchronization behavior is unchanged

#### Scenario: Standalone commit remains unchanged

- **WHEN** a caller invokes commitChanges without branch options
- **THEN** the existing root-scoped commit behavior continues without the new currentBranch guard
