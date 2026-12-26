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

The package SHALL map port errors to stable workflow outcome kinds while preserving an internal error detail when available.

#### Scenario: Authentication failure

- **WHEN** the port reports an authentication error during clone
- **THEN** the clone outcome reports `auth` rather than throwing a raw transport error

#### Scenario: Rebase conflict

- **WHEN** replaying a commit reports a conflict
- **THEN** the pull-rebase outcome reports `conflict`

#### Scenario: Unexpected clone failure

- **WHEN** clone catches an unexpected error with a message
- **THEN** the outcome reports `internal` with that message as detail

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

The package SHALL push the current branch, update its remote-tracking ref after success, and perform one pull-rebase followed by one push without an automatic retry.

#### Scenario: Successful sync

- **WHEN** pull-rebase and push succeed
- **THEN** sync returns the pull result and the remote-tracking ref equals the local tip

#### Scenario: Pull failure

- **WHEN** pull-rebase fails
- **THEN** sync returns that failure without calling push

#### Scenario: Push rejected

- **WHEN** push fails after a successful pull-rebase
- **THEN** sync returns the push failure without automatically pulling or pushing again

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

The package SHALL accept credentials through explicit caller input and SHALL never log or persist token values.

#### Scenario: Diagnostics contain no token

- **WHEN** clone or synchronization runs with credentials and diagnostic observer
- **THEN** observed diagnostics contain no token value and at most a boolean token-presence flag
