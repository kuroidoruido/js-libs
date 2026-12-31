# repository-registry Specification

## Purpose

Defines repository and project lookup, per-repository instance reuse and failure isolation for applications managing multiple repositories.

## Requirements

### Requirement: Repository factory identity

The registry SHALL obtain one repository instance per canonical repository id from the configured factory and reuse it for every project of that repository. Different ids SHALL receive independently created instances.

#### Scenario: Projects share their repository

- **WHEN** two projects with different paths reference the same repository id
- **THEN** both lookups return the same repository instance and retain their own paths

#### Scenario: Different repositories are independent

- **WHEN** two canonical repository ids are resolved
- **THEN** the factory creates separate instances with separate mutable workflow state

### Requirement: Project lookup

The registry SHALL resolve projects by repository id and path, preserve each path as application-owned input and report unknown repository or project lookups as not-found outcomes.

#### Scenario: Unknown project path

- **WHEN** a lookup uses an existing repository id but an unregistered path
- **THEN** the result is not-found and no repository instance is created for that path

### Requirement: Independent synchronization failures

A synchronization failure in one repository SHALL be returned for that repository without cancelling or changing another repository's synchronization.

#### Scenario: One repository fails

- **WHEN** two registered repositories synchronize and only one fails
- **THEN** the failure is isolated to its repository and the other repository can complete successfully

### Requirement: Injected credential resolution

Credential decryption and token retrieval SHALL remain behind an injected resolver; the registry SHALL pass only the referenced envelope identity to that resolver and SHALL NOT interpret envelope payloads.

#### Scenario: Fake resolver supplies credentials

- **WHEN** a repository operation needs authentication
- **THEN** the injected resolver supplies the credentials and no cryptographic operation occurs in the registry

#### Scenario: Resolver failure stays at the repository boundary

- **WHEN** credential resolution fails for one repository
- **THEN** that repository returns the failure without exposing the envelope or affecting another repository

### Requirement: Explicit operation context

Repository synchronization SHALL receive `branch` from the caller and `remoteName` from factory options and SHALL NOT infer either value from a project path or credential envelope.

#### Scenario: Custom branch and remote name

- **WHEN** a caller synchronizes branch `trunk` through factory remote name `upstream`
- **THEN** the shared Git workflow receives `trunk`, `upstream` and the resolved credentials unchanged

### Requirement: Separate Expo composition

The package SHALL expose Expo repository composition through a separate entry point so root contracts, codec and registry tests can run in plain Node without loading Expo.

#### Scenario: Root import remains portable

- **WHEN** a Node consumer imports only the root contracts, codec or registry API
- **THEN** no Expo module is loaded and fake repository factories remain usable

#### Scenario: Expo entry composes the selected adapter

- **WHEN** a consumer uses the Expo entry with injected filesystem and credential resolver
- **THEN** repository composition uses the selected Expo Git adapter without changing root API behavior
