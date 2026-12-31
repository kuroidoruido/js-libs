# Spec Delta

## MODIFIED Requirements

### Requirement: Credential confidentiality

The package SHALL accept credentials through explicit caller input and SHALL NOT emit or persist either username or password in canonical, URI-component, URI, legacy, double-URI-component, standard form-encoded, double standard form, lowercase-percent variants of those forms, or UTF-8/latin1 representations within diagnostic free-text values, including scope and namespace. Fixed schema enums and object keys are excluded from free-text matching. Presence flags SHALL contain only booleans.

#### Scenario: Diagnostics contain no token

- **WHEN** clone or synchronization runs with credentials and diagnostic observer
- **THEN** observed diagnostics contain no token value and at most a boolean token-presence flag

#### Scenario: Both credential fields are redacted in every workflow

- **WHEN** clone, pull-rebase, push, sync, or commit-and-sync emits messages, errors, URLs, or nested details containing the supplied username or password
- **THEN** neither canonical credential values nor any listed encoded representations appear in the observed diagnostics and the workflow outcome is unchanged

#### Scenario: Clone username detail uses a safe redaction marker

- **WHEN** clone emits its start diagnostic with a `repoUsername` detail and marking the supplied forms with `[redacted]` leaves no supplied form in the final text
- **THEN** the detail contains `[redacted]` rather than the supplied username or any listed encoded representation of it

#### Scenario: Redaction marker collision uses empty fallback

- **WHEN** marking `repoUsername` or another diagnostic value with `[redacted]` would retain, introduce, or recombine any supplied credential form, including username `red` with password `acted`
- **THEN** affected credential occurrences are removed without a marker, no supplied form remains in the observed diagnostics, and an affected `repoUsername` is empty

#### Scenario: Encoded credential representations are redacted

- **WHEN** diagnostic text contains a credential as a canonical value, a lowercase-percent variant of the canonical value, a URI component, a URI, a legacy component form, a legacy URI form, a double-URI-component value, a standard form-encoded value, a double standard form value, a lowercase-percent variant of any of those forms, or UTF-8 bytes decoded as latin1
- **THEN** every supplied representation is replaced before the diagnostic is observed

#### Scenario: Empty and malformed Unicode credentials are safe

- **WHEN** a credential is empty or contains a lone surrogate
- **THEN** empty values cause no over-redaction, the canonical non-empty value remains redacted, and diagnostic emission does not throw

#### Scenario: Free-text metadata collisions are redacted

- **WHEN** `scope` or `namespace` contains a supplied credential form
- **THEN** those free-text values use the safe marker or empty fallback, while fixed schema enums and object keys remain unchanged and excluded from matching

## ADDED Requirements

### Requirement: Credential redaction scope

Credential redaction SHALL cover every workflow that accepts credentials (clone, pull-rebase, push, sync and commit-and-sync). APIs that never receive credentials, such as commitChanges and WriteScheduler, SHALL stay outside the redaction scope and SHALL be documented as requiring callers not to place secrets in commit messages or namespaces.

#### Scenario: Credential-less APIs stay outside redaction scope

- **WHEN** `commitChanges` or `WriteScheduler` emits diagnostics without any credentials input
- **THEN** no credential redaction is performed because no credentials were supplied, and the public documentation states that callers must not place secrets in commit messages or namespaces

### Requirement: Credential redaction exclusions and raw details

Mixed-percent-case variants, partial case changes, inner-lowercase double forms, double `encodeURI` forms, hybrid serializations and other encodings such as Base64 and HTML entities SHALL be excluded from credential redaction, and the permanent gate SHALL pin every excluded family on the covered bases. Non-string detail values SHALL NOT bypass redaction when stringified. Raw clone failure `detail` SHALL be documented as requiring caller sanitization with the exported collision-safe helper.

#### Scenario: Excluded encodings stay out of scope

- **WHEN** diagnostic text contains a mixed-percent-case, partial case change, inner-lowercase double (mixed-case double variants coincide with the covered lowercase-double form), double-`encodeURI`, hybrid, Base64, HTML entity or arbitrarily encoded credential representation
- **THEN** the package makes no redaction guarantee for that representation and the permanent gate pins every excluded family on the covered bases for each fixture so widening coverage requires a spec change

#### Scenario: Non-string detail values cannot bypass redaction

- **WHEN** a diagnostic detail value is a bigint whose string form contains a supplied credential form
- **THEN** the stringified value is redacted like any other string, while plain numbers and booleans keep their type and are documented as non-credential vectors

#### Scenario: Raw clone failure detail is caller-sanitized

- **WHEN** clone fails with an unexpected error whose message contains a credential-bearing URL
- **THEN** the emitted diagnostics are redacted while the returned `detail` remains raw, and the public documentation requires callers to sanitize it with the exported collision-safe `redactDiagnosticText` helper before logging or persisting it
