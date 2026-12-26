# write-scheduler Specification

## Purpose

Defines the reusable local-first scheduling behavior for Git-backed applications. It covers debounced commits and pushes, immediate flushes, pending-message recovery and independent repository state without prescribing a UI state library.

## Requirements

### Requirement: Debounced commit batching

The scheduler SHALL batch pending action messages into one commit after a caller-configured delay, defaulting to 20 seconds, and restart that delay when a new action is recorded.

#### Scenario: Burst becomes one commit

- **WHEN** several actions are recorded within the commit delay
- **THEN** one commit is created with one action message per line

#### Scenario: New action resets the delay

- **WHEN** an action is recorded before the pending commit delay expires
- **THEN** the commit waits for a full new delay after that latest action

### Requirement: Decoupled push scheduling

The scheduler SHALL schedule synchronization after a caller-configured delay following each debounced commit attempt, defaulting to 60 seconds, rather than pushing in the commit operation.

#### Scenario: Push waits for its own delay

- **WHEN** a debounced commit attempt completes
- **THEN** synchronization is not immediate and starts only when the push delay expires

#### Scenario: Successful push refreshes

- **WHEN** scheduled synchronization succeeds
- **THEN** the caller's refresh callback is notified once

#### Scenario: Failed push stays local

- **WHEN** scheduled synchronization fails
- **THEN** no refresh is notified and no automatic retry timer is created

### Requirement: Failed commit recovery

The scheduler SHALL restore an uncommitted batch before actions recorded during the attempt and retain it for a later action burst or flush.

#### Scenario: Debounced commit fails

- **WHEN** a debounced commit returns a failure or throws
- **THEN** its messages remain pending, no push is scheduled and a later flush retries the same messages

#### Scenario: New action during failed attempt

- **WHEN** another action is recorded while a commit attempt is in flight and that attempt fails
- **THEN** the failed batch is restored before the newer action in the pending message order

### Requirement: Immediate flush

The scheduler SHALL clear pending timers and deadlines on flush, immediately commit and synchronize pending messages, or only synchronize when no message is pending.

#### Scenario: Flush with pending actions

- **WHEN** flush runs with pending messages
- **THEN** their batch is committed and synchronized once without waiting for either debounce delay

#### Scenario: Flush without pending actions

- **WHEN** flush runs without pending messages
- **THEN** no commit is created, synchronization runs once and the outcome reports `committed: false`

#### Scenario: Successful flush refreshes

- **WHEN** flush synchronization succeeds
- **THEN** the caller's refresh callback is notified once

### Requirement: Post-commit failure handling

The scheduler SHALL NOT restore or recommit a batch whose commit phase completed before a synchronization failure.

#### Scenario: Sync fails after commit

- **WHEN** flush reports a synchronization failure with `commitCompleted: true`
- **THEN** the batch stays cleared and the next flush retries only synchronization

#### Scenario: Thrown flush failure

- **WHEN** the commit-and-sync operation throws before completing the commit
- **THEN** flush preserves the rejection and restores the batch before newer messages

### Requirement: Independent repository state

Each scheduler instance SHALL own its pending messages, timers and repository configuration without sharing mutable state with another repository.

#### Scenario: Two active repositories

- **WHEN** two scheduler instances record and flush actions independently
- **THEN** neither instance commits, clears or synchronizes the other instance's messages

### Requirement: Observable scheduling state

The scheduler SHALL expose pending count, pending message lines and commit/push deadlines through framework-independent reads or callbacks.

#### Scenario: Deadlines follow scheduling activity

- **WHEN** actions are recorded, commits and pushes run, or flush clears timers
- **THEN** consumers can observe the corresponding pending messages and current or cleared deadlines without Angular signals
