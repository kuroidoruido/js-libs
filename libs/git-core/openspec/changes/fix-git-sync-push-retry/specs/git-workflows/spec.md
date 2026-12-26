# Spec Delta

## MODIFIED Requirements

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
