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
- Mixed-percent-case variants, lowercase `encodeURI` forms, double `encodeURI`, Base64, HTML, or arbitrary custom encodings beyond the explicit representations in the spec delta.
- Version selection, commits, publication, sync, or archive.

## Decisions

### 1. Own secret expansion in git-core

Add `src/diagnostic-secrets.ts` with an exported `expandDiagnosticSecrets` function and re-export it from the package root. It filters empty values, retains canonical values, adds URI-component/URI, double-URI-component, form (`+` for spaces), lowercase-percent-component, and UTF-8/latin1 forms, deduplicates them, and returns longest values first with a deterministic tie-break. Mixed-percent-case and `encodeURI`-derived case/double forms are deliberately excluded.

A small pure-TypeScript UTF-8 encoder produces the latin1 representation without `Buffer` or `TextEncoder`; lone surrogates use the standard replacement character while the canonical input remains available for redaction. Encoding transformations are isolated so malformed Unicode cannot prevent diagnostic emission.

**Alternatives considered:** adding `buffer` would violate the zero-runtime-dependency and ES2022-only constraints; leaving expansion in `git-isomorphic` would force core to depend on an adapter or retain divergent implementations.

### 2. Expand at the diagnostic boundary, not in each workflow

`emitDiagnostic` expands its supplied raw secrets before recursive sanitization. Credential-bearing workflows pass `[credentials.username, credentials.password]`; `commitChanges`, which has no credentials, remains unchanged. `syncRepository` continues to rely on `pullRebase` and `push`, while `commitAndSync` supplies both fields to its commit-phase and catch diagnostics.

This keeps workflow code small and ensures messages, error names/messages/codes, URLs, and nested details all use the same expansion. Existing sensitive keys remain omitted and `hasToken` remains boolean.

Each string is redacted in one earliest-match pass, preferring the longest secret at the same index, without rescanning markers inserted by that pass. The final string is then checked against every expanded form. If any form remains, redaction restarts from the original string with empty replacements and repeats until no form remains; every fallback pass shortens the string, guaranteeing termination while preserving non-secret text. `repoUsername` becomes `[redacted]` only when the marked final string is clean; an affected `repoUsername` is empty after fallback.

**Alternatives considered:** expanding separately in every workflow risks missed call sites; mutable global secrets would leak across concurrent repositories and operations. Sequential split/join is rejected because later secrets can match inside earlier markers and splice cleartext, while a fixed marker without a final all-form check cannot handle short or recombining credentials.

### 3. Reuse the core helper through the existing adapter changes

The lot-2 isomorphic change replaces its local expansion implementation with an import/re-export of the core function and passes raw secrets to core diagnostics. Its `DiagnosticHeadRedactor` remains local because chunk-boundary handling belongs to HTTP tracing. Expo already imports expansion through `git-isomorphic`, so it inherits the core implementation without a new dependency direction.

**Alternatives considered:** duplicating the helper in all three packages would allow behavior drift; moving the streaming redactor into core would add an unrelated transport concern.

## Risks / Trade-offs

- [Short values or marker collisions can reintroduce credentials] → Empty values are ignored, matching is earliest/longest, every final string is checked against all forms, and unsafe marked results use the empty fallback; short-value over-redaction is accepted rather than leaking credentials.
- [Pure-TypeScript UTF-8 encoding can diverge from platform behavior] → Use fixed Unicode scalar/UTF-8 rules and independent ASCII/Unicode/latin1 fixtures, including lone surrogates and supplementary code points.
- [Adapter and core artifacts can temporarily disagree] → Build and test in core → isomorphic → Expo → Inku Kami order and treat earlier packs, registry artifacts, APKs, and smoke results as historical until repeated.
- [New redaction can change diagnostic snapshots] → Update only affected expectations and assert that Git outcomes and credential arguments passed to ports remain unchanged.

## Migration Plan

1. Implement and validate the core helper and workflow regressions without changing package versions.
2. Align the existing isomorphic lot-2 change to consume the core helper, then rebuild and retest Expo and Inku Kami against the coordinated sources.
3. Regenerate packs and integration evidence; previously published packages, APKs, and smoke results do not prove this fix.
4. Request separate explicit authorization for coordinated versions, commits, publication, sync, and archive. Rollback after publication requires a new approved patch release; do not mutate published tags or artifacts.
