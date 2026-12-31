# expo-fs-adapter Specification

## Purpose

Defines the Expo legacy filesystem boundary used by Git consumers. It covers pure path, error and stats helpers plus an injectable Expo filesystem client with structured diagnostics and no application-runtime coupling.

## Requirements

### Requirement: Expo-free pure entry point

The package SHALL expose URI, path, filesystem-error and stats helpers from a root entry point that has no static Expo or React Native import.

#### Scenario: Bare Node import

- **WHEN** a Node consumer imports the pure root entry point without mocking Expo modules
- **THEN** every pure helper loads and executes without an Expo or React Native runtime

### Requirement: URI decoding and encoding

The package SHALL strip `file://` and repeatedly decode URI paths until stable, preserve invalid escapes, pass existing file URIs through, and encode path segments when constructing Expo URIs, including decoded suffixes under an encoded document prefix. Relative empty-directory fallbacks SHALL use absolute `file:///…` paths rather than treating the first segment as a URI authority.

#### Scenario: Double-encoded Expo Go path

- **WHEN** a document URI contains double-encoded characters such as `%2540`, including a decoded suffix with spaces, `@`, `%` or Unicode
- **THEN** decoding reaches the stable decoded path and encoding preserves the Expo prefix while encoding every suffix segment

#### Scenario: Invalid escape and existing file URI

- **WHEN** a path contains an invalid escape or an existing `file://` URI is supplied
- **THEN** invalid text is preserved rather than throwing and the existing file URI passes through unchanged

### Requirement: Parameterized repository layout

The package SHALL create repository, Git and worktree paths from caller-supplied document directory and repository identity, with relative resolution anchored at the supplied worktree and no module-level Expo read or hardcoded application name.

#### Scenario: Custom application identity

- **WHEN** a caller supplies a document directory and repository directory name other than `inku-kami`
- **THEN** all generated repository, Git and worktree paths use those values

#### Scenario: Relative and missing document directory

- **WHEN** a caller resolves `.` or a child path, including when `documentDirectory` is undefined, null or empty
- **THEN** resolution remains anchored at the generated worktree and relative fallback URIs use an absolute `file:///…` path with encoded segments

### Requirement: Filesystem error and stats mapping

The package SHALL map Expo missing-file errors to Node-style `ENOENT` for resolved and rejected LegacyFS results, preserve unrelated errors, and convert structural Expo file information to Node-compatible stats with consistent modes and timestamps.

#### Scenario: Missing-file variants

- **WHEN** an Expo error reports a missing file by code or message
- **THEN** the converted error is `ENOENT` while an unrelated error passes through unchanged

#### Scenario: File and directory stats

- **WHEN** file or directory information is converted
- **THEN** modes distinguish file `0o100644` from directory `0o40755`, modification time is multiplied by 1000, related timestamps alias consistently and documented size defaults apply

### Requirement: Expo file and directory operations

The injectable Expo filesystem client SHALL preserve UTF-8 and base64 reads/writes (including Node's string encoding form), create parents before writes and renames, tolerate only already-existing parents, surface other parent failures, make deletion idempotent and explicitly import `Buffer` rather than relying on a global.

#### Scenario: Text and binary round trip

- **WHEN** UTF-8 or base64 content is written and read through the client
- **THEN** the content round-trips with the expected encoding and explicit `Buffer` conversion

#### Scenario: Parent creation and deletion

- **WHEN** a write or rename targets a missing parent, or deletion targets an existing or missing path
- **THEN** required parents are created in order, existing parents are tolerated and deletion remains idempotent, including a rejected `ENOENT`

#### Scenario: Unexpected parent failure

- **WHEN** parent creation rejects with permission, quota or another non-duplicate error during write or rename
- **THEN** the error is mapped and surfaced, the write or move is not attempted, and one unexpected-failure diagnostic is emitted

### Requirement: Metadata and unsupported operations

The client SHALL implement `stat` and `lstat` with the documented stats mapping and SHALL reject `readlink` and `symlink` as unsupported while cleanly rejecting invalid argument-type probes.

#### Scenario: Metadata lookup

- **WHEN** stat or lstat succeeds, resolves `{ exists: false }`, or rejects with an Expo missing-file error
- **THEN** the result follows the stats contract or the mapped `ENOENT` behavior without an unexpected-failure diagnostic

#### Scenario: Unsupported links and invalid probes

- **WHEN** a caller requests readlink, symlink or an invalid argument-type probe
- **THEN** links report unsupported operation and the invalid probe rejects cleanly without being mistaken for a missing file

### Requirement: Filesystem diagnostics

The client SHALL emit caller-namespaced structured diagnostics for unexpected filesystem failures and SHALL NOT require an application logger or emit credential values. Its `withDiagnosticSecrets` seam SHALL redact supplied values from error messages and paths for one operation without storing credentials in the base client.

#### Scenario: Unexpected failure

- **WHEN** an unexpected filesystem operation fails, including when a scoped error message or path contains a supplied credential
- **THEN** one diagnostic identifies the operation and redacted path before the error is rethrown, and serialized entries contain no credential value

#### Scenario: Expected silent failures

- **WHEN** a missing-file error or invalid argument-type probe occurs
- **THEN** no unexpected-failure diagnostic is emitted and serialized diagnostics contain no credential value
