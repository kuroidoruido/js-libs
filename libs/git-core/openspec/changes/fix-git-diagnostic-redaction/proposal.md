# Proposal

## Why

Git-core currently redacts only credential passwords, while clone diagnostics also emit `repoUsername`; encoded credentials can therefore remain visible in URLs, errors, and structured details. This leaves a confidentiality gap in the shared workflows used by both Git adapters.

## What Changes

- Extend diagnostic redaction to both `credentials.username` and `credentials.password` in clone, pull-rebase, push, sync, and commit-and-sync workflows, including the emitted `repoUsername` detail.
- Redact canonical credential values and their URI-component/URI, double-URI-component, form-encoded, lowercase-percent-component, and UTF-8/latin1 representations from messages, errors, URLs, and nested diagnostic details. Other encodings remain out of scope.
- Emit `[redacted]` only when the final diagnostic text contains none of the supplied forms; otherwise remove credential values with empty replacements until no supplied form remains, including when a marker would reintroduce or splice a credential.
- Add a shared, runtime-independent secret-expansion helper in git-core and export it so the existing adapter changes can consume the same implementation without a core-to-adapter dependency.
- Add regression coverage for every credential-bearing workflow and for encoded, Unicode, empty, malformed-surrogate, and redaction-marker collision inputs; update the public diagnostic documentation.
- Preserve existing Git outcomes, retry behavior, credential passing, and boolean presence flags. No public workflow signature is removed or changed.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `git-workflows`: strengthen the Credential confidentiality requirement to cover both credential fields and their encoded representations in every credential-bearing workflow diagnostic.

## Impact

- Affected code: `src/diagnostic-secrets.ts` (new), `src/diagnostics.ts`, `src/clone.ts`, `src/sync.ts`, `src/commit.ts`, `src/index.ts`, their tests, and `README.md`.
- Public API: adds a diagnostic secret-expansion export; existing workflow inputs and outcomes remain compatible, while raw usernames no longer appear in diagnostics.
- Dependent packages: `git-isomorphic` and `git-expo` are realigned through their existing lot-2 changes; git-core gains no adapter or new runtime dependency.
- Version selection, commits, publication, spec synchronization, and archiving remain outside this change's implementation authorization.
