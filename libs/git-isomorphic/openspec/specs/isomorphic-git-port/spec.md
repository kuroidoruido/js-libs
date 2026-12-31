# isomorphic-git-port Specification

## Purpose

Defines the reusable isomorphic-git port extracted from Inku Kami. It covers primitive Git operations, transport error mapping, generic worktree and history reads, and HTTP diagnostics with runtime configuration supplied by the caller.

## Requirements

### Requirement: Runtime independence

The package SHALL expose its port as plain TypeScript without Angular, Expo, React Native or application-module imports.

#### Scenario: Plain Node consumer

- **WHEN** a Node consumer imports the package and supplies fake filesystem and HTTP clients
- **THEN** the port loads and executes without an application or mobile runtime

### Requirement: Explicit repository configuration

The package SHALL accept filesystem, HTTP client, worktree directory, Git directory, default remote name and diagnostic namespace through its public factory, and SHALL honor per-call remote overrides.

#### Scenario: Custom repository identity

- **WHEN** a caller supplies separate worktree and Git directories, remote `upstream` and namespace `notes`
- **THEN** every operation uses those values without Inku Kami defaults

#### Scenario: Per-call remote override

- **WHEN** an operation supplies a remote name different from the factory default
- **THEN** that operation uses the override while other operations retain the default

### Requirement: Repository command fidelity

The port SHALL pass both `dir` and `gitdir` to every repository-local isomorphic-git operation (`listServerRefs` is HTTP-only and accepts neither), use protocol v1 for remote-ref discovery, preserve single-branch fetch behavior and distinguish an omitted tags option from explicit `true` or `false`.

#### Scenario: Separate worktree and Git directory

- **WHEN** any repository primitive executes with distinct `dir` and `gitdir` values
- **THEN** the underlying call receives both values and never falls back to `dir/.git`

#### Scenario: Remote discovery and fetch options

- **WHEN** remote refs are listed or a branch is fetched
- **THEN** discovery uses protocol v1, fetch uses `singleBranch: true`, and tags is omitted only when the caller omitted it

### Requirement: Ref and checkout semantics

The port SHALL preserve symbolic and force ref-write options, force checkout, normalize an unavailable current branch to `null`, and return `null` only from the explicitly nullable ref lookup.

#### Scenario: Ref write and checkout options

- **WHEN** a caller writes a symbolic or forced ref and then checks out a branch
- **THEN** the underlying operations receive the supplied ref options and `force: true` for checkout

#### Scenario: Nullable lookups

- **WHEN** the current branch or an explicitly nullable ref is unavailable
- **THEN** the corresponding result is `null` while non-nullable operations continue to surface their errors

### Requirement: History and worktree reads

The port SHALL return newest-first history with commit timestamps in milliseconds and trimmed messages, support path-filtered history with normalized prefixes, and list checked-out worktree files as repository-relative paths.

#### Scenario: Commit mapping

- **WHEN** history entries are returned by the transport
- **THEN** their order is preserved, `committer.timestamp` is multiplied by 1000 and commit messages are trimmed

#### Scenario: Path-filtered history

- **WHEN** a history prefix has a trailing slash or is empty
- **THEN** a nonempty prefix is normalized before filtering and an empty prefix omitted from the underlying query

#### Scenario: Worktree listing

- **WHEN** a caller lists worktree files
- **THEN** the result contains repository-relative files from the supplied worktree and Git directories

### Requirement: Port-boundary error mapping

The port SHALL convert raw transport failures to `git-core` `GitError` values with stable kinds, messages and causes, preserving structured remote-rejection payloads for canonical retry classification.

#### Scenario: Remote-advance rejection

- **WHEN** a push fails with a structured non-fast-forward rejection or failed remote ref update
- **THEN** the thrown `GitError` preserves the raw payload as its cause and remains classifiable as a remote-advance conflict

#### Scenario: Authentication failure

- **WHEN** the transport reports HTTP 401 or 403
- **THEN** the thrown `GitError` has kind `auth` and retains the raw message and cause

#### Scenario: Unexpected failure

- **WHEN** a non-nullable primitive fails for an unclassified reason
- **THEN** the error is surfaced with its message and cause rather than converted to a nullable result

### Requirement: Credential confidentiality

The port SHALL supply caller-provided credentials only to the requested authentication callback and SHALL NOT log or persist credential values. Operation-scoped filesystem and HTTP diagnostics, including response previews, SHALL redact both supplied credential values without shared mutable secret state.

#### Scenario: Authentication callback

- **WHEN** an operation requires credentials
- **THEN** its authentication callback returns exactly the caller-supplied username and password for that operation

#### Scenario: Diagnostic redaction

- **WHEN** diagnostics are emitted for an operation involving credentials, including scoped filesystem failures and HTTP response previews
- **THEN** serialized entries contain no credential value and at most a boolean token-presence flag

### Requirement: HTTP diagnostics

The package SHALL provide a delegating HTTP wrapper that emits caller-namespaced diagnostics for ref advertisements and upload-pack completion without requiring an application logger.

#### Scenario: Completed trace

- **WHEN** a traced ref advertisement or upload-pack request completes
- **THEN** one structured entry reports the URL, status, byte count and a bounded body preview after completion

#### Scenario: Passthrough and early termination

- **WHEN** an unrelated request passes through or a traced body is terminated early
- **THEN** the request or termination is delegated unchanged and no completion entry is emitted for the early termination

### Requirement: Real Node interoperability

The port SHALL support the primitives required for full clone, fetch, push, divergent rebase and conflict handling against a real isomorphic-git remote using a temporary Node filesystem.

#### Scenario: Clone and push round trip

- **WHEN** a real temporary remote is cloned and a new commit is pushed through the port
- **THEN** the remote contains the pushed commit and the local refs remain consistent

#### Scenario: Divergent history and conflict

- **WHEN** local and remote histories diverge, including a conflicting edit
- **THEN** the exposed fetch, merge-base, replay and push primitives support the expected rebase result or surface the conflict without repository corruption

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
