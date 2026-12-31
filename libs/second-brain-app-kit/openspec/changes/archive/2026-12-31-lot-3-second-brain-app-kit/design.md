# Design

## Context

See `proposal.md` for motivation and the three delta specs for required behavior. The package currently contains only its local OpenSpec setup. Existing `git-core` contracts use abstract ports, explicit options and discriminated outcomes; `git-expo` already owns Expo filesystem and Git composition.

The user selected runtime dependencies on `git-core` and `git-expo`, pure ports and settings descriptors, canonical `version: 1` with opaque credentials, and no legacy production read or migration in Inku Kami.

## Goals / Non-Goals

**Goals:**

- Keep contracts, codec and registry usable in plain Node with fake adapters.
- Make repository identity, credential resolution and Expo composition explicit and replaceable.
- Preserve unknown configuration data and isolate mutable state per repository.
- Provide a small, documented `0.1.0` API with executable examples and permanent tests.

**Non-Goals:**

- No credential encryption/decryption, SecureStore implementation or production config migration; those belong to lot 4.
- No generic PAL parser, PAL command model, UI component, Angular provider or native renderer.
- No document scheduler, commit/sync lifecycle or refresh orchestration; those belong to lot 5.
- No production rewiring in Inku Kami, npm publication or Git commit in this change.

## Decisions

### 1. Two public entry points

The root `src/index.ts` exports contracts, canonical types, codec functions and registry APIs. It must not import Angular, Expo, React Native or PAL code.

A separate `./expo` entry exports the Expo repository factory and imports `@anthonypena/git-expo/git` plus the required `git-core` workflows. The package declares both `git-core` and `git-expo` as runtime dependencies, as selected, but root imports remain portable. Neither entry imports PAL or another application business format. tsup builds both entries and externalizes every `@anthonypena/*` import.

**Alternative considered:** importing Expo from the root for a shorter API. Rejected because it would make every codec/contract consumer load mobile modules and weaken plain-Node tests.

### 2. Minimal application contracts

`ConfigAdapter<T>` is an abstract port with these exact operations, where `ConfigResult` is the discriminated result defined below. The package supplies a canonical implementation; applications may wrap it to map their own preferences.

```ts
abstract decode(source: string): ConfigResult<T>;
abstract encode(value: T): ConfigResult<string>;
```

`MarkdownDocumentAdapter<TModel, TCommand>` has these exact operations:

```ts
abstract parse(source: string, path: string): TModel;
abstract apply(source: string, command: TCommand): string | null;
```

`parse` returns the application model and the application owns parser errors. `apply` returns the edited source or `null` when the application rejects the command; the adapter preserves that `null` and never substitutes the original source or performs I/O. The consuming application owns the model, parser, command validation and command effects. This lot does not add storage, scheduling or refresh methods to that port.

`SettingsSection<TMetadata>` is a read-only data descriptor with `id`, `label`, `preferenceKey` and `metadata`. It contains no component, template, injection token or rendering callback.

**Alternative considered:** UI-coupled settings components and a full document lifecycle port. Rejected because UI extraction and document lifecycle are later lots.

### 3. Concrete version-1 schema

The canonical shape adds the references needed to make the PLAN's cardinality executable:

```json
{
  "version": 1,
  "username": "fixture-user",
  "primaryRepository": "personal",
  "repositories": [
    {
      "id": "personal",
      "url": "https://example.invalid/fixture/repo.git",
      "username": "fixture-forge-user",
      "credential": "personal-pat"
    }
  ],
  "projects": [{ "repository": "personal", "path": "books" }],
  "credentials": [
    { "id": "personal-pat", "ciphertext": "FAKE_CIPHERTEXT_NOT_A_SECRET" }
  ],
  "preferences": { "language": "fr" }
}
```

- Repository `id`, `url`, `username` and `credential` are required known fields.
- `primaryRepository` and `projects[].repository` reference repository ids.
- `repositories[].credential` references a credential envelope id.
- Credential envelopes require only a unique string `id`; all other payload fields are opaque.
- A project is identified by the pair `(repository, path)`; no additional project id is invented.
- `preferences` is a required JSON object, possibly empty, whose contents are application-owned.

Known fields are validated. Unknown fields are retained at the root and inside every nested object, and array order is retained. Serialization may normalize whitespace to two-space JSON with a trailing newline; preservation is semantic, not byte-for-byte source formatting.

**Alternative considered:** defining cryptographic envelope fields or legacy compatibility now. Rejected because those would change lot 4 scope and couple the codec to one application's history.

### 4. Safe codec results

Pure codec operations and `ConfigAdapter` use these exact result shapes:

```ts
type ConfigResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ConfigCodecError };

interface ConfigCodecError {
  readonly kind: string;
  readonly path: string;
  readonly message: string;
}
```

Errors carry a stable kind, a field path and a safe message. They never stringify a credential envelope or include ciphertext, tokens or resolved credentials.

The codec performs no I/O, logging, encryption or decryption. Tests cover unsupported versions, malformed known fields, duplicate ids, dangling repository/credential references, nested unknown fields and fake-secret redaction.

**Alternative considered:** throwing raw JSON parsing errors. Rejected because errors would lack stable paths and could accidentally expose sensitive input.

### 5. Registry and injected repository factory

The registry is constructed from a validated canonical document, a repository factory and a credential resolver. It caches one repository handle per repository id and resolves projects by `(repository, path)`. Project paths remain opaque and never create additional Git, scheduler or worktree instances.

The credential resolver receives repository and credential ids, not envelope payloads. It returns the `git-core` credentials needed for an operation or a safe failure. A future lot-4 vault can load and decrypt the envelope behind that port without changing registry behavior.

Repository handles expose synchronization through the shared `git-core` workflows. The factory requires an explicit `remoteName`; every synchronization operation requires `branch` through a caller-supplied `branchFor(repositoryId)` callback, and the credential resolver supplies credentials. The registry passes `{ branch, remoteName, credentials }` to the workflow and never infers branch or remote name from a project path or credential envelope. The codec does not add a branch field in lot 3. Current `git-core` and `git-expo` declarations also require a diagnostic `namespace`: the concrete Git-core handle and Expo factory receive it explicitly from the caller, with an optional diagnostics observer, and propagate it without hardcoding an application identity.

A sync-all operation starts independent repository operations and collects per-repository outcomes rather than failing fast, so one failure does not cancel another repository. The Expo factory composes `createExpoGitPort` with caller-supplied Expo filesystem/path options and delegates synchronization to `git-core` with that explicit operation context. It does not duplicate clone, pull-rebase, push or scheduling algorithms.

**Alternative considered:** constructing independent Git state per project or decrypting envelopes inside the registry. Rejected because the PLAN requires repository-scoped mutualization and lot 4 owns credential cryptography.

### 6. Package, tests and documentation

Use the existing `js-libs` ESM, strict TypeScript, tsup, ESLint and Prettier conventions. Set version `0.1.0`, `sideEffects: false`, root and `./expo` exports, local OpenSpec devDependency and build/test/typecheck/lint/pretty/openspec scripts. Runtime dependencies on `git-core` and `git-expo` use `workspace:*` during local development, following the existing lib convention; packing may normalize them but does not pin or publish a registry version. Do not change the workspace-root manifest to host package-specific tooling.

Add colocated Vitest coverage for contracts, codec and registry; plain-Node root-import and built-ESM smoke tests; fake Expo composition tests; and an executable README example. Source and built-artifact scans cover both entries and prove that neither contains PAL or another application business-format import. Fixtures use `.invalid` URLs and explicit fake secrets only. README documents experimental status, npm and local installation, both entry points, API, errors, dependencies, platforms, limits, validation commands and local OpenSpec.

### 7. Inku Kami integration boundary

The separate `lot-3-app-kit-integration` change consumes the root contracts through local `npm link` or `file://` before any publication decision. `pal-config.ts` maps only canonical `preferences` for language, colors and implicit tags. `pal-document.ts` delegates to the existing PAL parser and line edits. `app-definition.ts` exposes settings descriptors and exercises the registry with fake repositories.

Production providers and the current SecureStore/configuration path remain unchanged. The app change extends architecture rules for `src/formats/`, `src/app-definition.ts` and the new package boundary before implementation.

## Risks / Trade-offs

- **[Risk] Direct `git-expo` dependency increases the install surface** → isolate it behind `./expo`, externalize internal packages and prove root imports in plain Node.
- **[Risk] Opaque credentials limit real authenticated operations** → inject credential resolution and claim only fake-composition evidence until lot 4; never simulate cryptography.
- **[Risk] New id/reference fields could conflict with a future canonical revision** → review the concrete version-1 example now and cover every reference with validation tests.
- **[Risk] Unknown-field preservation conflicts with strict validation** → validate only known fields and clone unknown data without interpreting it.
- **[Risk] Repository sharing could leak project state** → share only repository-scoped handles and keep project paths and application state separate.
- **[Risk] New Inku Kami files bypass architecture rules** → extend the AST architecture gate in the separate app change before adding imports.

## Migration Plan

1. Review and apply the lib change: scaffold, contracts, codec, registry, Expo entry, tests and README.
2. Run the full package gate and plain-Node built-artifact smoke test.
3. Consume the package locally from the separate Inku Kami change, implement only the canonical fixtures/adapters and run the application gates without production rewiring.
4. Verify and archive both changes after their evidence is recorded. Publication, dependency pinning for release and any commit require separate explicit approval.

Rollback removes the new package and app-side fixture adapters plus any local link. No production configuration or user data is migrated, so no data rollback is required.
