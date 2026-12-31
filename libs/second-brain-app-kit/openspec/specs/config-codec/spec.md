# config-codec Specification

## Purpose

Defines the portable version-1 configuration document shared by applications while preserving application-owned data and credential confidentiality.

## Requirements

### Requirement: Canonical document shape

The codec SHALL accept and emit version `1` documents containing `username`, `primaryRepository`, `repositories[]`, `projects[]`, `credentials[]` and `preferences`.

#### Scenario: Minimal document round-trip

- **WHEN** a valid minimal version-1 document is parsed and serialized
- **THEN** every required top-level field and its value is preserved

### Requirement: Repository and project identity

Each repository SHALL have a unique string `id`, `url`, `username` and `credential` reference. `primaryRepository` and each `projects[].repository` SHALL reference an existing repository; each project SHALL be identified by its repository id and `path`.

#### Scenario: One repository with two projects

- **WHEN** two projects reference one repository with different paths
- **THEN** both project identities resolve to that repository and retain their distinct paths

#### Scenario: Duplicate or dangling repository reference

- **WHEN** repository ids are duplicated or a project references an unknown repository
- **THEN** the document is rejected with the offending field path

### Requirement: Opaque credential envelopes

Each credential envelope SHALL have a unique string `id` and remain an opaque JSON object. Every `repositories[].credential` SHALL reference an existing envelope; the codec SHALL NOT encrypt, decrypt or interpret cryptographic parameters.

#### Scenario: Credential payload preserved without cryptography

- **WHEN** a fake encrypted envelope is parsed and serialized
- **THEN** its id and payload remain unchanged and no cryptographic operation occurs

#### Scenario: Dangling credential reference

- **WHEN** a repository references an unknown credential id
- **THEN** the document is rejected at the repository credential field

### Requirement: Unknown-field preservation

Unknown JSON fields SHALL survive parsing and serialization at the document root and within repositories, projects, credentials and preferences, without changing array order.

#### Scenario: Nested future extension

- **WHEN** a document contains unknown nested extension data
- **THEN** a parse/serialize round-trip preserves that data and the original array ordering

### Requirement: Application-owned preferences

The codec SHALL preserve `preferences` as an application-owned JSON object and SHALL NOT assign meaning to PAL colors, implicit tags, language or other application-specific keys.

#### Scenario: Different application preference shapes

- **WHEN** two documents use different preference keys and nested values
- **THEN** each document round-trips its own preferences without normalization or rejection

### Requirement: Safe validation errors

The codec SHALL reject missing or unsupported versions, malformed known fields, duplicate identifiers and dangling references with path-scoped errors that never serialize credential envelope contents.

#### Scenario: Missing version

- **WHEN** a document has no `version` field
- **THEN** parsing fails at `version` and produces no normalized document

#### Scenario: Unsupported version

- **WHEN** a document declares a version other than `1`
- **THEN** parsing fails at `version` and produces no normalized document

#### Scenario: Credential error redaction

- **WHEN** validation fails near a credential containing fake ciphertext
- **THEN** the error identifies its field path without including the envelope payload or ciphertext
