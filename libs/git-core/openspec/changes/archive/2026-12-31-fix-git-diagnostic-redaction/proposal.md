# Proposal

## Why

Git-core currently redacts only credential passwords, while clone diagnostics also emit `repoUsername`; encoded credentials can therefore remain visible in URLs, errors, and structured details. This leaves a confidentiality gap in the shared workflows used by both Git adapters.

## What Changes

- Extend diagnostic redaction to both `credentials.username` and `credentials.password` in clone, pull-rebase, push, sync, and commit-and-sync workflows, including the emitted `repoUsername` detail.
- Redact canonical credential values and their lowercase-percent variants, URI-component/URI, lowercase URI, legacy component and legacy URI forms with lowercase variants, double-URI-component, standard form-encoded with lowercase and double forms, and UTF-8/latin1 representations from messages, errors, URLs, nested diagnostic details, and free-text `scope`/`namespace` values. Fixed schema enums and object keys are explicitly excluded from free-text matching to preserve public types and accessors. Mixed-percent-case, double `encodeURI`, hybrid and arbitrary other encodings remain explicitly excluded and pinned by the permanent gate.
- Keep credential-less APIs (`commitChanges`, `WriteScheduler`) outside the redaction scope and document that callers must not place secrets in commit messages or namespaces; stringify bigint details through redaction so non-string values cannot bypass it, record numeric details as an accepted residual limit with their concrete vector, and export a collision-safe `redactDiagnosticText` helper so callers can sanitize raw `CloneOutcome.detail` without unsafe sequential replacement.
- Emit `[redacted]` only when the final diagnostic text contains none of the supplied forms; otherwise remove credential values with empty replacements until no supplied form remains, including when a marker would reintroduce or splice a credential.
- Add a shared, runtime-independent secret-expansion helper in git-core and export it so the existing adapter changes can consume the same implementation without a core-to-adapter dependency.
- Add regression coverage for every credential-bearing workflow and for encoded, Unicode, empty, malformed-surrogate, non-string and redaction-marker collision inputs; harden the permanent plain-Node gate with independent oracles in both directions, an encoded credential text sweep and mutation proofs; update the public diagnostic documentation.
- Preserve existing Git outcomes, retry behavior, credential passing, and boolean presence flags. No public workflow signature is removed or changed.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `git-workflows`: strengthen the Credential confidentiality requirement to cover both credential fields and their encoded representations in every credential-bearing workflow diagnostic, and add requirements for the redaction scope (credential-less APIs) and for exclusions, non-string values and raw clone failure details.

## Impact

- Affected code: `src/diagnostic-secrets.ts` (new), `src/diagnostics.ts`, `src/clone.ts`, `src/sync.ts`, `src/commit.ts`, `src/index.ts`, their tests, `scripts/smoke-node.mjs` and `README.md`.
- Public API: adds diagnostic secret-expansion and collision-safe text-redaction exports; existing workflow inputs and outcomes remain compatible, while raw usernames no longer appear in diagnostics.
- Dependent packages: `git-isomorphic` and `git-expo` are realigned through their existing lot-2 changes; git-core gains no adapter or new runtime dependency.
- Version selection, commits, publication, spec synchronization, and archiving remain outside this change's implementation authorization.
