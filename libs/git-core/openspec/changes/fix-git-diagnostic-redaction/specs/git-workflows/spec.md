# Spec Delta

## MODIFIED Requirements

### Requirement: Credential confidentiality

The package SHALL accept credentials through explicit caller input and SHALL never log or persist either username or password values in canonical, URI-component, URI, double-URI-component, form-encoded, lowercase-percent-component, or UTF-8/latin1 representations. Diagnostic presence flags SHALL contain only booleans.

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

- **WHEN** diagnostic text contains a credential as a URI component, URI, double-URI-component value, form-encoded value, lowercase-percent-component variant, or UTF-8 bytes decoded as latin1
- **THEN** every supplied representation is replaced before the diagnostic is observed

#### Scenario: Empty and malformed Unicode credentials are safe

- **WHEN** a credential is empty or contains a lone surrogate
- **THEN** empty values cause no over-redaction, the canonical non-empty value remains redacted, and diagnostic emission does not throw
