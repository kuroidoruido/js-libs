# Design

## Context

`emitDiagnostic` already recursively sanitizes messages, errors, and details, but its callers supply only `[credentials.password]`. Clone also emits `repoUsername`, which is not a sensitive key and therefore remains visible. The isomorphic adapter has a local expansion helper; Expo consumes it through that adapter. Git-core targets ES2022 without DOM or Node types and declares no runtime dependencies.

## Goals / Non-Goals

**Goals:**

- Make credential expansion and redaction deterministic, operation-scoped, and shared by core and its adapters.
- Preserve existing workflow signatures, outcomes, retry behavior, and recursive sensitive-key removal.
- Keep the package runtime-independent and safe for concurrent operations.

**Non-Goals:**

- Credential storage, transport authentication, Git error classification, and workflow retry changes.
- A streaming HTTP preview redactor; that remains an adapter concern.
- Credential redaction for APIs that never receive credentials (`commitChanges`, `WriteScheduler`); their callers are documented as responsible for not placing secrets in commit messages or namespaces.
- Mixed-percent-case variants, partial single-digit case changes, inner-lowercase double forms, double `encodeURI`, hybrid standard/component serializations, Base64, HTML, unreserved-character percent encoding, or arbitrary custom encodings beyond the explicit representations in the spec delta. Every excluded family is pinned by the permanent gate.
- Version selection, commits, publication, sync, or archive.

## Decisions

### 1. Own secret expansion in git-core

Add `src/diagnostic-secrets.ts` with an exported `expandDiagnosticSecrets` function and re-export it from the package root. It filters empty values, retains canonical values and their lowercase-percent variants, adds URI-component/URI, lowercase URI, legacy component and legacy URI forms (`+` for spaces) with lowercase variants, double-URI-component, standard `application/x-www-form-urlencoded` form with lowercase, double and lowercase-double forms, and UTF-8/latin1 forms, deduplicates them, and returns longest values first with a deterministic tie-break. Standard form uses the URLSearchParams-safe alphanumeric/`*`/`-`/`.`/`_` set, `+` for spaces, uppercase percent bytes and USVString replacement; the legacy forms are retained for compatibility. Mixed-percent-case, partial single-digit case changes, inner-lowercase double forms, double `encodeURI`, hybrid and arbitrary other encodings are deliberately excluded and pinned as exclusions by the permanent gate, for every covered base and every fixture. Lowercasing a double-encoded form is a no-op only when no lettered triplet survives outside `%25`; a secret containing a space produces `%2B` in the double standard form, so its lowercase-percent variant is covered too. Inner-lowercase double variants remain exclusions pinned on both double bases; mixed-case double variants coincide with the covered lowercase-double form.

A small pure-TypeScript UTF-8 encoder produces the latin1 representation and the bytes used by standard form serialization without `Buffer` or `TextEncoder`; lone surrogates use the standard replacement character while the canonical input remains available for redaction. Encoding transformations are isolated so malformed Unicode cannot prevent diagnostic emission. Independent URLSearchParams fixtures cover standard form characters that `encodeURIComponent` leaves literal, including `~ ! ' ( )`.

**Alternatives considered:** adding `buffer` would violate the zero-runtime-dependency and ES2022-only constraints; leaving expansion in `git-isomorphic` would force core to depend on an adapter or retain divergent implementations.

### 2. Expand at the diagnostic boundary, not in each workflow

`emitDiagnostic` expands its supplied raw secrets before recursive sanitization. Credential-bearing workflows pass `[credentials.username, credentials.password]`; `commitChanges` and `WriteScheduler`, which never receive credentials, remain outside the redaction scope and are documented as such, so the same commit message is redacted in `commitAndSync` but not in credential-less APIs. `syncRepository` continues to rely on `pullRebase` and `push`, while `commitAndSync` supplies both fields to its commit-phase and catch diagnostics.

This keeps workflow code small and ensures messages, error names/messages/codes, URLs, and nested details all use the same expansion. Existing sensitive keys remain omitted and `hasToken` remains boolean. Bigint detail values are stringified _through_ the same redaction so they cannot bypass it; plain numbers and booleans keep their type and are documented as non-credential vectors because credentials are caller-supplied strings. `CloneOutcome.detail` stays raw by design (the port-boundary error mapping requirement relies on the original message) and is documented as requiring caller sanitization. The exported `redactDiagnosticText(text, secrets)` helper exposes the same collision-safe algorithm for that caller use, because sequential split/join replacement can splice cleartext inside earlier markers and leave credentials visible. Plain numbers and booleans keep their type: a numeric detail equal to a numeric credential is an accepted residual limit, recorded with its concrete vector rather than described as a non-vector.

Each string is redacted in one earliest-match pass, preferring the longest secret at the same index, without rescanning markers inserted by that pass. The final string is then checked against every expanded form. If any form remains, redaction restarts from the original string with empty replacements and repeats until no form remains; every fallback pass shortens the string, guaranteeing termination while preserving non-secret text. `repoUsername` becomes `[redacted]` only when the marked final string is clean; an affected `repoUsername` is empty after fallback.

Free-text `scope` and `namespace` values use this same collision-safe redaction. The fixed `level` enum and object keys are schema metadata rather than free-text credential values, so they are explicitly excluded from matching: redacting them would break public types and `details.*` accessors, especially for single-character credentials. This exclusion is part of the spec contract rather than an untested implementation assumption.

**Alternatives considered:** expanding separately in every workflow risks missed call sites; mutable global secrets would leak across concurrent repositories and operations. Sequential split/join is rejected because later secrets can match inside earlier markers and splice cleartext, while a fixed marker without a final all-form check cannot handle short or recombining credentials.

### 3. Reuse the core helper through the existing adapter changes

The lot-2 isomorphic change replaces its local expansion implementation with an import/re-export of the core function and passes raw secrets to core diagnostics. Its `DiagnosticHeadRedactor` remains local because chunk-boundary handling belongs to HTTP tracing. Expo already imports expansion through `git-isomorphic`, so it inherits the core implementation without a new dependency direction.

**Alternatives considered:** duplicating the helper in all three packages would allow behavior drift; moving the streaming redactor into core would add an unrelated transport concern.

## Risks / Trade-offs

- [Short values or marker collisions can reintroduce credentials] → Empty values are ignored, matching is earliest/longest, every final string is checked against all forms, and unsafe marked results use the empty fallback; short-value over-redaction is accepted rather than leaking credentials.
- [Pure-TypeScript UTF-8 encoding can diverge from platform behavior] → Use fixed Unicode scalar/UTF-8 rules and independent ASCII/Unicode/latin1 fixtures, including lone surrogates and supplementary code points.
- [Standard form or free-text metadata can leak credentials] → Match URLSearchParams with independent `~ ! ' ( )`/Unicode fixtures, redact `scope`/`namespace`, and assert all free-text values while keeping fixed schema enums and keys explicitly excluded.
- [Adapter and core artifacts can temporarily disagree] → Build and test in core → isomorphic → Expo → Inku Kami order and treat earlier packs, registry artifacts, APKs, and smoke results as historical until repeated.
- [New redaction can change diagnostic snapshots] → Update only affected expectations and assert that Git outcomes and credential arguments passed to ports remain unchanged.
- [Permanent gates can pass while a leak exists] → An adversarial review found three gate blind spots: coverage assertions placed inside the `try` that handles throwing encoders (swallowed by `catch`), no-leak assertions referencing only the library's own expansion (auto-referential), and an exhaustive sweep crossing only raw texts. The smoke now computes independent `URLSearchParams`/`encodeURIComponent`/`encodeURI`/`Buffer` oracles in both directions (oracle form must be covered, and the union of library and oracle forms must not appear in output), sweeps encoded credential texts, inspects non-string primitives, and is mutation-tested against removed forms, removed metadata redaction and the bigint bypass.

## Migration Plan

1. Implement and validate the core helper and workflow regressions without changing package versions.
2. Align the existing isomorphic lot-2 change to consume the core helper, then rebuild and retest Expo and Inku Kami against the coordinated sources.
3. Regenerate packs and integration evidence; previously published packages, APKs, and smoke results do not prove this fix.
4. Request separate explicit authorization for coordinated versions, commits, publication, sync, and archive. Rollback after publication requires a new approved patch release; do not mutate published tags or artifacts.
5. Close the verification findings with standard form, lowercase URI/legacy and free-text metadata regressions, synchronize the updated delta, harden the permanent gates with independent oracles and mutation proofs, and repeat coordinated gates plus an independent adversarial re-review. Earlier APK/device evidence remains historical until a separately approved native rebuild and smoke.
