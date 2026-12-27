# Spec Delta

## Purpose

Defines the Expo legacy filesystem boundary used by Git consumers. It covers pure path, error and stats helpers plus an injectable Expo filesystem client with structured diagnostics and no application-runtime coupling.

## ADDED Requirements

### Requirement: Expo-free pure entry point

The package SHALL expose URI, path, filesystem-error and stats helpers from a root entry point that has no static Expo or React Native import.

#### Scenario: Bare Node import

- **WHEN** a Node consumer imports the pure root entry point without mocking Expo modules
- **THEN** every pure helper loads and executes without an Expo or React Native runtime

### Requirement: URI decoding and encoding

The package SHALL strip `file://` and repeatedly decode URI paths until stable, preserve invalid escapes, pass existing file URIs through, and encode path segments when constructing Expo URIs.

#### Scenario: Double-encoded Expo Go path

- **WHEN** a document URI contains double-encoded characters such as `%2540`
- **THEN** decoding reaches the stable decoded path and encoding maps it back to the corresponding Expo URI

#### Scenario: Invalid escape and existing file URI

- **WHEN** a path contains an invalid escape or an existing `file://` URI is supplied
- **THEN** invalid text is preserved rather than throwing and the existing file URI passes through unchanged

### Requirement: Parameterized repository layout

The package SHALL create repository, Git and worktree paths from caller-supplied document directory and repository identity, with relative resolution anchored at the supplied worktree and no module-level Expo read or hardcoded application name.

#### Scenario: Custom application identity

- **WHEN** a caller supplies a document directory and repository directory name other than `inku-kami`
- **THEN** all generated repository, Git and worktree paths use those values

#### Scenario: Relative and missing document directory

- **WHEN** a caller resolves `.` or a child path, including when `documentDirectory` is undefined or empty
- **THEN** resolution remains anchored at the generated worktree and URI construction follows the documented empty-directory fallback

### Requirement: Filesystem error and stats mapping

The package SHALL map Expo missing-file errors to Node-style `ENOENT`, preserve unrelated errors, and convert structural Expo file information to Node-compatible stats with consistent modes and timestamps.

#### Scenario: Missing-file variants

- **WHEN** an Expo error reports a missing file by code or message
- **THEN** the converted error is `ENOENT` while an unrelated error passes through unchanged

#### Scenario: File and directory stats

- **WHEN** file or directory information is converted
- **THEN** modes distinguish file `0o100644` from directory `0o40755`, modification time is multiplied by 1000, related timestamps alias consistently and documented size defaults apply

### Requirement: Expo file and directory operations

The injectable Expo filesystem client SHALL preserve UTF-8 and base64 reads/writes, create parents before writes and renames, tolerate existing parents, make deletion idempotent and explicitly import `Buffer` rather than relying on a global.

#### Scenario: Text and binary round trip

- **WHEN** UTF-8 or base64 content is written and read through the client
- **THEN** the content round-trips with the expected encoding and explicit `Buffer` conversion

#### Scenario: Parent creation and deletion

- **WHEN** a write or rename targets a missing parent, or deletion targets an existing or missing path
- **THEN** required parents are created in order, existing parents are tolerated and deletion remains idempotent

### Requirement: Metadata and unsupported operations

The client SHALL implement `stat` and `lstat` with the documented stats mapping and SHALL reject `readlink` and `symlink` as unsupported while cleanly rejecting invalid argument-type probes.

#### Scenario: Metadata lookup

- **WHEN** stat or lstat succeeds or reports a missing path
- **THEN** the result follows the stats contract or the mapped `ENOENT` behavior

#### Scenario: Unsupported links and invalid probes

- **WHEN** a caller requests readlink, symlink or an invalid argument-type probe
- **THEN** links report unsupported operation and the invalid probe rejects cleanly without being mistaken for a missing file

### Requirement: Filesystem diagnostics

The client SHALL emit caller-namespaced structured diagnostics for unexpected filesystem failures and SHALL NOT require an application logger or emit credential values.

#### Scenario: Unexpected failure

- **WHEN** an unexpected filesystem operation fails
- **THEN** one diagnostic identifies the operation and path before the error is rethrown

#### Scenario: Expected silent failures

- **WHEN** a missing-file error or invalid argument-type probe occurs
- **THEN** no unexpected-failure diagnostic is emitted and serialized diagnostics contain no credential value
