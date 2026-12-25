# Design

## Context

See `proposal.md` for motivation and the two delta specs for required behavior. The current Inku Kami workflows combine reusable Git algorithms with Angular injection, application connection storage, fixed `origin` refs, console logging and signal-based debug state. The existing tests are the characterization baseline; the package must also run independently in plain Node.

The shared `js-libs` build defaults bundle `@anthonypena/*` imports, while the refactor plan requires internal package dependencies to remain external. The new package has no internal runtime dependency in `0.1.0`, but its build configuration must not reverse that rule.

## Goals / Non-Goals

**Goals:**

- Provide a small ESM public API with explicit ports and per-operation repository options.
- Keep the current Inku Kami adapter and Angular-facing use-case APIs usable through thin wrappers.
- Make scheduler timing, state observation, logging and refresh side effects explicit and testable.
- Preserve behavior exactly, including the absence of an automatic push retry in the canonical sync workflow.

**Non-Goals:**

- No transport implementation, secure store, `ConnectionInfo`, PAL rule or UI component moves into the package.
- No Angular compatibility layer, signals, dependency-injection container or console logger in the package.
- No adapter extraction, native build or push-retry behavior change. npm publication is a separate explicitly approved workflow, not an apply step in this change.

## Decisions

### 1. Public API: explicit functions plus one stateful scheduler

Expose root exports from `src/index.ts` for:

- `GitPort`, `Credentials`, `ServerRef`, `Commit`, `StatusRow` and repository option types;
- Git error and outcome types, including `GitError` and pull-error mapping;
- `cloneRepository`, `pullRebase`, `push`, `syncRepository`, `commitChanges` and `commitAndSync`;
- `WriteScheduler`, its timing/logger ports and scheduling state types.

Clone, pull-rebase, push, sync and commit functions receive a `GitPort` plus an options object. Options carry the remote name, branch or root path as applicable, credentials where required, author identity, logging namespace and an optional diagnostic observer. Clone also receives a `resetRepository` callback so the app-specific sandbox reset does not enter the core port.

**Alternative considered:** moving the existing Angular classes unchanged. Rejected because it would preserve the coupling this lot removes. A generic DI container was also rejected as unnecessary infrastructure.

### 2. Core port with an app-owned extension

Define the core `GitPort` as an abstract TypeScript class containing only primitives used by the extracted workflows. Inku Kami keeps its current `GitPort` token as an abstract subclass that adds sandbox and worktree/debug methods. The existing `IsomorphicGitAdapter` therefore remains the implementation and Angular provider token.

Remote-aware primitive options are additive and optional at the transport edge. Core orchestration passes the caller's remote name; Inku Kami always supplies `origin`, which its current adapter supports. Non-origin transport support remains a lot-2 adapter concern.

**Alternative considered:** replacing the abstract class with an interface and creating a new Angular injection token. Rejected for lot 1 because it would force unnecessary composition-root and adapter changes.

### 3. Thin Inku Kami wrappers

The integration change keeps the current public use-case methods:

- `CloneRepo` maps its request and `resetSandbox` to `cloneRepository`; `rootPathExists` remains app-owned.
- `Sync` resolves `ConnectionInfo` and the token, then delegates to the core pull/push/sync functions.
- `CommitAndSync` maps root path and author identity to core commit options and preserves `commitCompleted` outcomes.
- `WriteScheduler` delegates to a core scheduler instance while retaining its current Angular signals and getters for the UI.

App-specific error types stay in Inku Kami. Git error/outcome types are re-exported or imported from the package so the current adapter and UI do not need a parallel error hierarchy.

### 4. Structured diagnostics without a package logger

Define a diagnostic observer receiving structured entries with level, namespace, scope, message, error and safe details. The package emits no console output by itself. Inku Kami adapts entries to its existing `logInfo`/`logError` functions and namespace convention.

Credentials are accepted only as operation inputs. Only credential token values are forbidden in diagnostic entries; `hasToken` is a boolean indicating token presence, not the token itself. Non-sensitive metadata such as `repoUsername` is allowed. Tests inspect serialized entries to prove that a fake token never appears.

**Alternative considered:** importing the Inku Kami logger or printing directly from the package. Rejected because it couples consumers to one application and makes secret redaction harder to verify.

### 5. Scheduler timing and state ports

`WriteScheduler` owns all mutable state per instance. Its constructor receives:

- commit-only, commit-and-sync and sync callbacks;
- a refresh callback and diagnostic observer;
- commit/push delays, defaulting to 20,000 and 60,000 ms;
- a timing port with `now`, `setTimeout` and `clearTimeout`;
- an optional state-change callback.

Pending messages, timer handles and deadlines are instance fields, never module globals. Pending count/lines and deadlines are plain reads; the state-change callback lets Inku Kami mirror them into its existing signals. Timer handles are opaque to avoid Node or DOM type dependencies.

**Alternative considered:** using Angular signals or global timers directly. Rejected because the package must run in plain Node and support independent repositories and deterministic fake timing.

### 6. Package and test conventions

Use the existing `js-libs` ESM, strict TypeScript, tsup, ESLint, Prettier and colocated `*.spec.ts` conventions. Set version `0.1.0`, root ESM/types exports, `sideEffects: false`, and scripts for build, test (`vitest run`), typecheck, lint and pretty. Declare `@fission-ai/openspec` `2.3.x` locally with an `openspec` script; do not add it to the workspace root.

Override the shared build defaults as needed to externalize `@anthonypena/*`, as required by the plan. No internal runtime dependency is introduced in `0.1.0`.

The README will document experimental status, installation by npm and local `file://`/`npm link`, a runnable fake-port example, public API, errors, dependencies, supported platforms, limits, validation commands and the local OpenSpec location.

### 7. Characterization before refactoring

Port the existing clone, sync, commit and scheduler cases to package tests against fake ports and fake timing. Add explicit cases for custom remote/root/identity, two independent schedulers, diagnostic token redaction, and the single-attempt push behavior. Then move the Inku Kami wrappers to the package without changing their external outcomes.

## Risks / Trade-offs

- **[Risk] The current adapter only supports `origin` while core options allow another remote name** → Inku Kami always passes `origin`; fake-port tests verify custom-name orchestration, and real non-origin transport remains explicitly deferred to lot 2.
- **[Risk] ESM declarations or exports resolve differently in Metro or a local link masks a missing manifest dependency** → validate the built package through `file://` or `npm link`, run the local application gate, then require a clean `npm ci` and the full gate after separately approved `0.1.0` publication before archive.
- **[Risk] Scheduler wrapper initialization order breaks signal mirroring** → initialize injected dependencies and signals before the core scheduler and retain deadline/flush characterization tests.
- **[Risk] Async record/flush races restore messages in the wrong order** → port the in-flight and thrown-failure tests before changing wrappers.
- **[Risk] The existing app spec expects a push retry that the code does not perform** → keep the user-selected no-retry behavior, add an explicit package test, and record the app spec/code discrepancy for a separate corrective change.

## Migration Plan

1. Implement and validate the package independently with fake ports and fake timing.
2. Build it and consume the local artifact from Inku Kami using `file://` or `npm link`.
3. Migrate wrappers incrementally, running their characterization tests and the local application gate.
4. Stop before final dependency manifest changes and archive. After separate explicit approval, publish `0.1.0`, pin that exact version in Inku Kami, update the lockfile and require a clean `npm ci` plus the full application gate.
5. Verify and archive both changes only after the publication-gated application evidence is recorded.

Rollback consists of restoring the app wrappers and removing the local package dependency. No native data migration is involved, and no publication is executed by this change.
