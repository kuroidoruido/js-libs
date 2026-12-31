# Spec Delta

## ADDED Requirements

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
