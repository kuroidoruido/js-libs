# Design

## Context

The current adapter mixes isomorphic-git calls with Angular injection, Expo filesystem paths, app-owned errors and application loggers. Its mocked tests pin the primitive behavior, but no real Node remote test exists. The coordinated `git-core` corrective change is the baseline for structured remote-rejection handling.

See `proposal.md` for scope and `specs/isomorphic-git-port/spec.md` for the public contract.

## Goals / Non-Goals

**Goals:**

- Provide a structural, framework-independent factory implementing every `git-core` `GitPort` primitive plus generic worktree listing and path-filtered history.
- Preserve current primitive behavior while making all repository identity and diagnostics injectable.
- Prove the package with mocked characterization tests and real local Smart HTTP integration tests.

**Non-Goals:**

- No Expo filesystem, sandbox layout, secure storage or application workflow ownership.
- No Angular injectable, application logger, hardcoded `origin` or Inku Kami path.
- No npm publication or native build without the later explicit gates.

## Decisions

### 1. Mirror the `git-core` package scaffold

Create an ESM `0.1.0` package with `tsup`, strict TypeScript, Vitest, ESLint, Prettier and local OpenSpec scripts. Runtime dependencies are limited to `@anthonypena/git-core`, `isomorphic-git` and the explicit `buffer` import required by tracing; shared `@anthonypena/*` imports remain externalized in the build.

Use the workspace dependency during development and verify that the packed manifest contains the approved registry version rather than a `workspace:` range. Root exports contain the factories and public structural types; no application entry point is required.

### 2. Expose structural factories rather than an Angular service

The main factory accepts:

- a promises-style filesystem structurally compatible with isomorphic-git;
- an HTTP client;
- `dir`, `gitdir`, default `remoteName` and diagnostic `namespace`;
- an optional diagnostic observer.

It returns the core port plus `listWorkFiles()` and `logPath()`. Remote-aware methods resolve `per-call remoteName ?? factory remoteName`. A separate HTTP factory wraps a supplied client with the supplied namespace and observer.

Export the structural filesystem type so `git-expo` can satisfy it without the current `expoFsClient as never` cast. No singleton is exported; composition and lifetime belong to the consumer.

**Alternative considered:** an injectable class was rejected because it would either retain Angular or require every consumer to provide a framework wrapper.

### 3. Centralize primitive invocation and error conversion

A single operation wrapper supplies operation-scoped `fs` and `http` clients plus `dir` and `gitdir`, invokes the requested primitive and converts failures once. Clients exposing `withDiagnosticSecrets` receive a temporary redaction scope for that operation; the scope is per call, not mutable global state, so concurrent credential-bearing operations cannot redact one another's diagnostics. Remote discovery uses protocol v1; fetch preserves `singleBranch: true` and omitted versus explicit tags; checkout remains forced; ref-write options pass through unchanged.

The package-owned raw-error mapper targets `git-core` `GitError` directly. It preserves message, `cause`, structured `code` and `data`, including `PushRejectedError` and `GitPushError` payloads needed by the corrected core classifier. HTTP 401/403 always map to `auth`, even if the message mentions a conflict; conflict wording takes precedence over other status mappings, 404 maps to `not-found`, recognized transport failures to `network`, and unknown failures to `internal`. Duplicate app-side `pullError`/`pushError` helpers are not moved because core now owns workflow outcome mapping. `listServerRefs` is HTTP-only and is explicitly exempt from the repository-local `dir`/`gitdir` rule.

Only explicitly nullable lookups swallow errors. `currentBranch` normalizes a missing value with `?? null`; other failures continue through the operation wrapper.

### 4. Keep history and worktree helpers generic

History mapping preserves transport order, multiplies committer timestamps by 1000 and trims messages. `logPath` strips one trailing slash from a nonempty prefix and omits `filepath` for an empty prefix. Worktree listing delegates to isomorphic-git with the injected directories and returns repository-relative paths.

These helpers remain in `git-isomorphic` because they depend only on Git operations. Expo directory creation, recursive deletion and UTF-8 file reads/writes remain in `git-expo`.

### 5. Make HTTP tracing independent and redacted

The tracing wrapper delegates unrelated requests unchanged and adapts sync or async request bodies without changing early `return()` behavior. It emits only after a traced ref advertisement or upload-pack completes, with URL, status, bytes and a preview bounded to the current 120 latin1 characters.

Diagnostics use `git-core` structured entries and the injected namespace. URL userinfo and sensitive query values are removed, authentication headers are never logged, and `Buffer` is explicitly imported from `buffer` rather than assumed as a global. The returned `TracedHttpClient` exposes `withDiagnosticSecrets`; the port applies it per credential-bearing operation so response previews and URLs are redacted with the same operation's credentials.

**Alternative considered:** retaining the application logger was rejected because it would recreate the dependency this package exists to remove.

### 6. Use two test layers

Port the existing mocked adapter, error and HTTP characterization tests into plain Vitest without the app's Angular Native plugin. Cover every primitive's arguments, nullable behavior, history mapping, structured causes and diagnostic redaction.

Add integration tests using a temporary Node filesystem and a disposable Smart HTTP remote on ephemeral localhost, backed by `git http-backend` or an equivalent local test server. Exercise real clone/fetch/push round trips and divergent histories, including a conflicting edit. No external network or developer credential is used; the system Git prerequisite is documented.

### 7. Reuse core diagnostic secret expansion

The coordinated `fix-git-diagnostic-redaction` change owns `expandDiagnosticSecrets` in `@anthonypena/git-core`. This package re-exports that function from its root instead of maintaining a divergent local implementation. The local `diagnostic-secrets.ts` module retains only `DiagnosticHeadRedactor`, because incremental chunk-boundary handling belongs to HTTP tracing.

The HTTP wrapper expands raw operation secrets only for its streaming `DiagnosticHeadRedactor`; structured entries passed to core `emitDiagnostic` receive the raw secrets so expansion happens once at the diagnostic boundary. Port operation failures likewise pass raw secrets to `emitDiagnostic`. Expo continues to import the expansion helper through `git-isomorphic`, preserving the existing dependency direction. This alignment changes implementation ownership, not the credential-confidentiality contract or package version.

## Risks / Trade-offs

- [The Expo filesystem only approximates isomorphic-git's fs type] → Export a structural contract and prove the composition in `git-expo`; do not hide mismatches with `as never`.
- [Remote-rejection wording varies by server] → Preserve structured causes and test both structural payloads and conservative message fallbacks in the coordinated core tests.
- [Local Smart HTTP fixtures can be platform-sensitive] → Use ephemeral ports, temporary directories and explicit server cleanup; document the system Git prerequisite and run the tests in CI.
- [Metro may still need consumer-level shims for isomorphic-git] → Remove this package's own global `Buffer` assumption, document remaining consumer prerequisites and prove them in the lot-2 APK gate.
- [Workspace dependency metadata can leak into a tarball] → Inspect the packed manifest and exports before any publication approval.

## Migration Plan

1. Scaffold and implement the package without modifying Inku Kami; keep the existing app adapter as the rollback path.
2. Run mocked and real Node integration tests, the full package gate, plain-Node import smoke test and strict OpenSpec validation.
3. Inspect the `0.1.0` tarball, then stop for separate publication approval.
4. Let `git-expo` consume the local package first; publish in dependency order only after explicit approval and validate Inku Kami through the separate integration change.
