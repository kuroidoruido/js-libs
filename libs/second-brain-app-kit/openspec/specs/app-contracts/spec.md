# app-contracts Specification

## Purpose

Defines the application-owned ports and settings metadata shared by consumers without prescribing UI frameworks or business formats.

## Requirements

### Requirement: Caller-implemented application ports

The package SHALL expose configuration and Markdown document contracts that consuming applications implement, while keeping parsing rules, storage adapters and business commands out of the root contract API.

#### Scenario: Plain Node consumer

- **WHEN** a Node consumer supplies fake configuration and document adapters
- **THEN** the contracts execute without Angular, Expo, React Native or PAL imports

### Requirement: Application-owned document semantics

The Markdown document contract SHALL accept application-defined models and commands and SHALL leave parsing and command effects to the consuming application.

#### Scenario: PAL semantics stay local

- **WHEN** a consumer supplies a PAL parser and a line-edit command
- **THEN** the contract invokes those implementations without translating them into a generic PAL format

#### Scenario: Rejected edit remains null

- **WHEN** an application command rejects an edit by returning `null`
- **THEN** the contract returns `null` without substituting the source or performing storage I/O

### Requirement: UI-independent settings descriptors

The package SHALL represent each settings section as data with a stable `id`, `label`, `preferenceKey` and application-owned `metadata`, without rendering or UI framework dependencies.

#### Scenario: Descriptor consumed without UI

- **WHEN** an application reads a settings descriptor in a Node test
- **THEN** it receives the same identity and preference mapping without loading a component or native runtime

#### Scenario: Application metadata preserved

- **WHEN** a descriptor contains application-specific options
- **THEN** the metadata remains unchanged and distinct from canonical configuration validation

### Requirement: Business-format independence

The package SHALL NOT import or depend on PAL or another application business format in either public entry point.

#### Scenario: Built entries remain business-format independent

- **WHEN** source and built root and Expo artifacts are scanned
- **THEN** neither entry contains a PAL or other application business-format import
