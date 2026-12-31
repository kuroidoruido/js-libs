# expo-git-composition Specification

## Purpose

Defines the composed Expo Git port built from `git-core` and `git-isomorphic`. It covers caller-specific repository layout, sandbox reset, worktree file operations and delegation of Git primitives without owning application identity or credential storage.

## Requirements

### Requirement: Explicit composition

The composed factory SHALL accept document directory, repository directory name, default remote name and diagnostic namespace, with injectable Expo filesystem, HTTP client and observer, and SHALL NOT export a singleton or hardcode an application identity.

#### Scenario: Custom application composition

- **WHEN** a caller supplies another repository name, remote and namespace with fake Expo and HTTP clients
- **THEN** the composed port uses only those values and requires no Inku Kami module

#### Scenario: Expo default boundaries

- **WHEN** a caller omits the optional Expo filesystem or HTTP client in the Expo entry point
- **THEN** only the documented Expo legacy filesystem and Smart HTTP web defaults are used inside that Expo subpath

### Requirement: Sandbox reset

The composed port SHALL recreate the caller's sandbox by creating the repository parent, deleting the Git and worktree directories idempotently, and recreating both before a clone.

#### Scenario: Reset ordering

- **WHEN** sandbox reset runs
- **THEN** repository parent creation precedes idempotent deletion, and both empty Git and worktree directories exist before clone begins

#### Scenario: Repeated reset

- **WHEN** reset runs when the Git or worktree directory is already absent
- **THEN** the reset completes without an idempotency error and leaves both directories ready

### Requirement: Worktree file operations

The composed port SHALL resolve caller-supplied repository-relative file and directory paths against its generated worktree, preserve UTF-8 reads/writes and parent directory creation, and return `null` from the explicitly nullable file read on failure.

#### Scenario: Nullable file read

- **WHEN** a worktree file is missing or unreadable
- **THEN** the nullable read returns `null` while write and directory failures remain surfaced

#### Scenario: Write and directory creation

- **WHEN** a caller writes a UTF-8 worktree file after ensuring its parent, or creates a nested worktree directory
- **THEN** the write uses the generated worktree path and directory creation includes parents without using an application absolute path

### Requirement: Composed port delegation

The composed object SHALL satisfy every `git-core` primitive plus generic worktree listing, path-filtered history, sandbox and worktree-file operations, delegating Git calls to `git-isomorphic` with the same filesystem, directories, HTTP, remote and diagnostics configuration.

#### Scenario: Core primitive delegation

- **WHEN** a consumer executes clone, fetch, push, ref, history, status or commit primitives through the composed object
- **THEN** `git-isomorphic` receives the call with the composed configuration and its result or `GitError` is returned unchanged

#### Scenario: Extended port compatibility

- **WHEN** a consumer supplies an app-owned port extending the core primitives with sandbox, worktree and debug reads
- **THEN** the composed object satisfies that structural contract without importing the app-owned class or duplicating Git algorithms

### Requirement: Runtime and credential boundaries

The package SHALL keep Expo-dependent imports inside explicit Expo subpaths and SHALL NOT own Angular injection, SecureStore, `ConnectionInfo`, credential keys, application loggers or PAL workflows. Diagnostic redaction SHALL be operation-scoped and SHALL NOT persist credentials in the composed port.

#### Scenario: Dependency and entry-point scan

- **WHEN** package source, manifests and built entry points are inspected
- **THEN** the pure root remains Expo-free and no forbidden application, Angular or credential-vault dependency is present

#### Scenario: Credentials remain caller-owned

- **WHEN** a composed operation receives credentials from its caller
- **THEN** they pass only to the requested Git authentication flow and temporary filesystem/HTTP redaction scopes, and no credential value is persisted or emitted in diagnostics or response previews
