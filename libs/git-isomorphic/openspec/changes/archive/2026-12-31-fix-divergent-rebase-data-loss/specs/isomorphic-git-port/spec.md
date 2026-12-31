# Spec Delta

## ADDED Requirements

### Requirement: Replay committer identity resolution
The port SHALL resolve cherry-pick committer identity without requiring repository `user.name`, using the replayed commit's committer name/email only as a fallback while preserving explicit repository configuration and generating a fresh replay timestamp.

#### Scenario: Repository identity is absent
- **WHEN** a commit is replayed without repository `user.name` or `user.email`
- **THEN** the replay uses the original commit committer's name and email, supplies no original timestamp, and succeeds

#### Scenario: Only repository email is configured
- **WHEN** repository `user.name` is absent but `user.email` is explicitly configured
- **THEN** the replay combines the original commit committer's name with the configured email

#### Scenario: Repository name is configured
- **WHEN** repository `user.name` is explicitly configured
- **THEN** committer resolution remains with the transport's repository configuration and the fallback does not replace it

#### Scenario: Real divergent replay without repository identity
- **WHEN** a real temporary Node remote and clone with diverged histories have no repository user configuration and the edited files do not conflict
- **THEN** the local-only commit replays onto the remote tip and both local and remote changes remain present
