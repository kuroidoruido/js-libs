# @anthonypena/git-core

**Experimental — version `0.2.0`.** The API and behavior contracts may change while the package is evaluated in consuming applications.

## Installation

### npm

After an explicitly approved publication:

```bash
npm install @anthonypena/git-core
```

No publication is performed by the current change.

### Local `file://` or `npm link`

From the consuming application, replace `/path/to/js-libs` with the local workspace path:

```bash
npm install --no-save file:///path/to/js-libs/libs/git-core
# or
npm link /path/to/js-libs/libs/git-core
```

Rebuild and reinstall or relink after every package change.

## Import and example

### Clone with a fake port

```ts
import { cloneRepository, GitPort } from '@anthonypena/git-core';

const port = Object.create(GitPort.prototype) as GitPort;
Object.assign(port, {
  listServerRefs: async () => [
    { ref: 'HEAD', oid: 'abc' },
    { ref: 'refs/heads/main', oid: 'abc' },
  ],
  initRepo: async () => {},
  addRemote: async () => {},
  fetch: async () => {},
  listRefs: async () => ['refs/remotes/origin/main'],
  resolveRef: async () => 'abc',
  writeRef: async () => {},
  checkout: async () => {},
  currentBranch: async () => 'main',
});

const outcome = await cloneRepository(port, {
  remoteUrl: 'https://example.invalid/repo.git',
  credentials: { username: 'fixture', password: 'FAKE_TOKEN_NOT_A_SECRET' },
  remoteName: 'origin',
  namespace: 'docs',
  resetRepository: async () => {},
});

console.log(outcome); // { ok: true, branch: 'main' }
```

The same example runs in `src/clone.spec.ts`.

### Commit and sync with a fake port

```ts
import { commitAndSync, GitPort } from '@anthonypena/git-core';

const port = Object.create(GitPort.prototype) as GitPort;
Object.assign(port, {
  currentBranch: async () => 'main',
  statusMatrix: async () => [['docs/added.md', 0, 2, 0]],
  addFile: async () => {},
  commit: async () => {},
  fetch: async () => {},
  resolveRef: async () => 'abc',
  resolveRefOrNull: async () => 'abc',
  writeRef: async () => {},
  push: async () => {},
});

const outcome = await commitAndSync(port, {
  rootPath: 'docs',
  message: 'Update docs',
  author: { name: 'fixture-user', email: 'fixture-user@localhost' },
  branch: 'main',
  credentials: { username: 'fixture', password: 'FAKE_TOKEN_NOT_A_SECRET' },
  remoteName: 'origin',
  namespace: 'docs',
});

console.log(outcome); // { ok: true, committed: true, result: 'up-to-date' }
```

This example runs in `src/commit.spec.ts`.

### Sync with a remote-advance retry

```ts
import { syncRepository, GitPort } from '@anthonypena/git-core';

const port = Object.create(GitPort.prototype) as GitPort;
let pushes = 0;
Object.assign(port, {
  fetch: async () => {},
  resolveRef: async () => 'abc',
  resolveRefOrNull: async () => 'abc',
  writeRef: async () => {},
  push: async () => {
    pushes += 1;
    if (pushes === 1) throw new Error('push rejected: non-fast-forward');
  },
});

const outcome = await syncRepository(port, {
  branch: 'main',
  credentials: { username: 'fixture', password: 'FAKE_TOKEN_NOT_A_SECRET' },
  remoteName: 'origin',
  namespace: 'docs',
});

console.log(outcome); // { ok: true, result: 'up-to-date' }
console.log(pushes); // 2: exactly one automatic retry
```

This example runs in `src/sync.spec.ts`.

### Schedule and flush writes

```ts
import { WriteScheduler, type SchedulerTiming } from '@anthonypena/git-core';

const runtimeTimers = globalThis as unknown as Pick<
  SchedulerTiming,
  'setTimeout' | 'clearTimeout'
>;
const timing: SchedulerTiming = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) =>
    runtimeTimers.setTimeout(callback, delayMs),
  clearTimeout: (handle) => runtimeTimers.clearTimeout(handle),
};

const scheduler = new WriteScheduler({
  commitOnly: async () => ({ ok: true, committed: true }),
  commitAndSync: async () => ({
    ok: true,
    committed: true,
    result: 'up-to-date',
  }),
  sync: async () => ({ ok: true, result: 'up-to-date' }),
  refresh: () => console.log('refresh mounted views'),
  namespace: 'docs',
  timing,
  onStateChange: (state) => console.log(state),
});

scheduler.record('Add book');
scheduler.record('Move book to reading');
const outcome = await scheduler.flush();

console.log(outcome); // { ok: true, committed: true, result: 'up-to-date' }
```

This example runs in `src/write-scheduler.spec.ts`; `flush()` clears the recording timer, so the example does not wait for the debounce delays.

## Public API

### `expandDiagnosticSecrets(secrets)`

Returns the non-empty credential representations used by diagnostic redaction: canonical values and their lowercase-percent variants, URI components and URIs, lowercase URI forms, legacy component and legacy URI forms (`%20` as `+`) with their lowercase variants, double-URI-component values, the standard `application/x-www-form-urlencoded` serialization (the `URLSearchParams` form, where space becomes `+` and `~`, `!`, `'`, `(`, `)` are percent-encoded) with its lowercase, double and lowercase-double forms, and UTF-8 bytes decoded as latin1. Mixed-percent-case variants, partial single-digit case changes, inner-lowercase double forms (mixed-case double variants coincide with the covered lowercase-double form), double-`encodeURI`, hybrid standard/component serializations and arbitrary other encodings (Base64, HTML entities, unreserved-character percent encoding) are explicitly excluded and pinned by the permanent gate on the covered bases. Compositions outside those bases (cross-base double encodings, triple encodings, transformed latin1) remain excluded by clause without an exhaustive pin, since that composition space is unbounded. Values are deduplicated and sorted longest first so complete credentials are redacted before their substrings. The helper uses plain TypeScript and requires no Node or DOM globals.

```ts
import { expandDiagnosticSecrets } from '@anthonypena/git-core';

const forms = expandDiagnosticSecrets(['a@b +%ü']);
console.log(forms.includes('a%40b%20%2B%25%C3%BC')); // true
console.log(forms.includes('a%2540b%2520%252B%2525%25C3%25BC')); // true
```

### `redactDiagnosticText(text, secrets)`

Redacts one free-text string with the same collision-safe algorithm used for diagnostic entries: earliest/longest single pass, final all-form verification, and empty fallback when the `[redacted]` marker would retain or recombine a supplied form. Exported for callers that must sanitize raw values outside diagnostics, such as `CloneOutcome.detail`, before logging or persisting them.

```ts
import { redactDiagnosticText } from '@anthonypena/git-core';

const safe = redactDiagnosticText(outcome.detail, [
  credentials.username,
  credentials.password,
]);
```

Do not replace this with sequential `split`/`join` substitution: later secrets can match inside earlier markers and splice cleartext, so credentials such as `red`/`acted` can remain visible. Always prefer this helper.

### Diagnostic confidentiality

`cloneRepository`, `pullRebase`, `push`, `syncRepository` and `commitAndSync` supply both `credentials.username` and `credentials.password` to `emitDiagnostic`, which expands them with the helper above before sanitizing messages, errors, nested details and the free-text `scope` and `namespace` values. The fixed `level` enum and the diagnostic schema keys are metadata, not free text, and are intentionally excluded from matching. Bigint detail values are stringified through the same redaction so they cannot bypass it. Plain numbers and booleans keep their type and are an accepted residual limit: a numeric detail equal to a numeric credential (for example `12345` against the password `'12345'`) produces textually identical log output and is not redacted. Clone emits `repoUsername` as `[redacted]` when the final marked value contains none of the supplied forms. If the marker would retain or recombine a form, affected credential occurrences are removed with empty replacements instead, so an affected `repoUsername` is empty. `hasToken` remains a boolean. Credential values passed to Git ports and workflow outcomes are not changed.

`commitChanges` and `WriteScheduler` never receive credentials, so they stay outside this redaction scope: no credential redaction is performed for them. Callers must not place secrets in commit messages or diagnostic namespaces. The same commit message is therefore redacted in `commitAndSync` diagnostics but not in credential-less API diagnostics.

### `cloneRepository(port, options)`

Clones one full branch through the supplied `GitPort`. Options require `remoteUrl`, `credentials`, `remoteName`, `namespace` and `resetRepository`; an optional `diagnostics` observer receives structured entries. The remote default branch is discovered from HEAD, with `main`, `master` and first-advertised fallbacks.

### `pullRebase(port, options)`

Fetches the caller's branch and remote, then returns `up-to-date`, `fast-forward` or `rebased`. Diverged local-only commits are replayed oldest first on a detached HEAD while the local branch ref remains at its pre-pull tip. After every pick succeeds, the workflow verifies that the branch has not advanced independently, writes the rebased tip, and checks out the branch. The supplied port must support `checkout(ref)` with a commit OID and `cherryPick(oid)` on a detached HEAD.

If initial checkout, replay, partial replay, or finalization fails, the pre-pull local branch tip and checked-out worktree are restored when recovery is permitted. An independently advanced branch tip is never overwritten: detection before finalization reports `conflict`, and recovery preserves the original failure. Recovery skips and failures emit credential-redacted diagnostics without replacing the original failure outcome. Options require `branch`, `credentials`, `remoteName` and `namespace`, with an optional `diagnostics` observer.

### `push(port, options)`

Pushes one branch through the supplied port and updates its remote-tracking ref after success. It accepts the same branch options as `pullRebase`. A push rejected because the remote advanced (non-fast-forward) reports a `conflict` failure; authentication failures report `auth` and ordinary transport failures report `network`.

### `syncRepository(port, options)`

Performs an initial pull-rebase followed by one push attempt and returns the pull result. A pull failure skips the push. When the first push is rejected because the remote advanced (`conflict`), sync performs exactly one more pull-rebase and one more push, then returns the latest pull result and updates the remote-tracking ref after success. A retry pull-rebase failure is returned without the second push, and a second remote-advance rejection returns `conflict` without further attempts. `auth` and ordinary `network` push failures return immediately without any automatic retry.

### `commitChanges(port, options)`

Stages additions, deletions and already-staged changes only at `rootPath` (or anywhere when it is empty), then commits with the caller's `message` and `author`. It returns `committed: false` without staging or committing when no row under the root changed. Standalone `commitChanges` does not read `currentBranch` and keeps its existing behavior on a detached HEAD.

### `commitAndSync(port, options)`

Before staging, `commitAndSync` requires `currentBranch()` to equal `options.branch`. A detached HEAD or different branch returns `{ ok: false, error: 'conflict', commitCompleted: false }` without staging, committing, synchronizing, or modifying refs or the worktree. A branch-check failure returns its mapped error with `commitCompleted: false`. Recovery after an interrupted detached replay is explicit: inspect and preserve the detached work, then intentionally check out or recover it; no automatic reattachment is attempted.

Its options combine `CommitOptions` and branch options. A successful result includes `committed` and the sync `result`. The automatic sync retry never repeats the commit phase, and every post-commit failure keeps `commitCompleted: true`.

### `WriteScheduler`

Construction requires `commitOnly(message)`, `commitAndSync(message)`, `sync()` and `refresh()` callbacks, plus a diagnostic `namespace` and optional `diagnostics` observer. `commitDelayMs` and `pushDelayMs` default to `DEFAULT_COMMIT_DELAY_MS` (20 seconds) and `DEFAULT_PUSH_DELAY_MS` (60 seconds).

The optional `timing` port supplies `now()`, `setTimeout()` and `clearTimeout()` with opaque timer handles; the default uses the runtime globals. `onStateChange` receives snapshots, while `pendingCount`, `pendingMessageLines`, `commitDueAt` and `pushDueAt` are plain getters. No Angular signal or UI state library is required.

`record(message)` adds one pending line and restarts the full commit delay. A successful debounced commit attempt schedules one debounced synchronization; a failed or thrown commit restores its batch before newer messages and creates no automatic retry. A successful synchronization calls `refresh()` once.

`flush()` clears pending timers and deadlines. With pending messages it immediately calls `commitAndSync()` once with one message per line; without pending messages it calls only `sync()` and reports `committed: false`. Success refreshes once. An uncommitted failed batch is restored before newer messages, a batch with `commitCompleted: true` stays cleared, and a thrown flush failure is rethrown after restoration.

### Repository contracts

`GitPort`, `Credentials`, `ServerRef`, `Commit`, `StatusRow`, `CommitAuthor` and the operation option types are exported from the package root. Repository paths and identities are caller-controlled; no Inku Kami sandbox or connection model is imported. `SchedulerTiming`, `WriteSchedulerOptions` and `WriteSchedulerState` are also exported from the package root.

## Errors

### Clone outcomes

`CloneOutcome` returns `{ ok: true, branch }` or `{ ok: false, error, detail? }`. Clone errors are `auth`, `not-found`, `network`, `invalid-url` and `internal`. An empty repository returns `not-found` with `error.clone.emptyRepo`; unexpected failures return `internal` with the available message. `detail` is **raw and unsanitized** (usually the caught error message, which can contain a credential-bearing URL): unlike diagnostic entries, outcomes are not redacted, so callers must sanitize `detail` with `redactDiagnosticText` before logging or persisting it.

### Sync outcomes

`PullRebaseOutcome` and `SyncOutcome` return `{ ok: true, result }` or `{ ok: false, error }`, with results `up-to-date`, `fast-forward` and `rebased`, and errors `conflict`, `auth` and `network`. `PushOutcome` returns `{ ok: true }` or a `conflict`/`auth`/`network` failure, where `conflict` means the push was rejected because the remote advanced. Synchronization retries exactly once after a remote-advance `conflict` and never retries `auth` or ordinary `network` failures.

### Commit outcomes

`CommitOutcome` returns `{ ok: true, committed }` or `{ ok: false, error }`. `SyncNowOutcome` returns `{ ok: true, committed, result }`, or `{ ok: false, error, commitCompleted }`. `commitCompleted: false` means the commit phase failed and synchronization did not start; `true` means a commit or no-op completed before a synchronization failure. Commit and sync errors use `conflict`, `auth`, `network` and `io` as declared by the exported outcome types.

### Scheduler outcomes

`flush()` returns `SyncNowOutcome`. Failed uncommitted batches remain pending for a later burst or flush; post-commit synchronization failures never cause a recommit. Debounced failures are reported through diagnostics without an automatic retry, while a thrown flush rejection is preserved for the caller.

## Dependencies

- Runtime dependencies: none.
- Internal runtime dependencies: none.
- Development tooling follows the workspace TypeScript, tsup, ESLint, Prettier and Vitest conventions.
- OpenSpec is declared locally as `@fission-ai/openspec` `~2.3.0`, not at the workspace root.

## Supported platforms and limits

- Plain TypeScript on Node.js `>=20`, published as ESM with declarations.
- No Angular, Expo, React Native or isomorphic-git runtime is included.
- A caller supplies the Git transport port, repository configuration, timing and diagnostic observer.
- Transport support, including non-`origin` remotes, depends on the caller's port implementation.
- Scheduler pending messages are in memory only; the caller decides when to flush on application hide, close or startup and owns any additional persistence.
- Secure credential storage, application connection models, PAL rules, refresh notifications and UI state remain outside this package.

## Build and validation

From the `js-libs` workspace root:

```bash
pnpm --filter @anthonypena/git-core build
pnpm --filter @anthonypena/git-core test
pnpm --filter @anthonypena/git-core test:node
pnpm --filter @anthonypena/git-core typecheck
pnpm --filter @anthonypena/git-core lint
pnpm --filter @anthonypena/git-core pretty
```

`test` runs Vitest and then `test:node`. The latter rebuilds the package and executes `scripts/smoke-node.mjs` in plain Node against the built ESM: root exports and declarations, runtime-import restrictions, direct and composed workflow behavior (sync, pull/push, commit and scheduler), diagnostic redaction, built clone marker collisions, the raw `CloneOutcome.detail` contract, non-string primitive handling, **30 differential UTF-8/URI cases** checked against independent `URLSearchParams`/`Buffer` oracles, **12,648 deterministic secret/text combinations**, targeted standard-form fixtures (`a~b`, `a!b'c(d)e`, `a ~b`), **178 encoded credential texts** produced by independent serializers (distinct oracle forms, including latin1 and lowercase double forms), and **116 pinned exclusion assertions** covering mixed and partial percent-case changes on every covered base, inner-lowercase double forms on both double bases, double `encodeURI`, hybrid serialization, unreserved-character encoding, Base64 and HTML entities, with empty candidates skipped and a non-vacuity guard per fixture. No-leak assertions use the union of the library expansion and the independent oracles, and coverage assertions sit outside the `try` that handles throwing encoders, so a dropped form fails the gate instead of disappearing from the reference set. All credentials are fixtures and all URLs use `example.invalid`; redaction assertions inspect `message`, `error`, `details` and the free-text `scope`/`namespace` values, including bigint primitives, and ignore the fixed `level` enum, static schema metadata, object keys, and plain numbers/booleans (documented residual limit).

## OpenSpec

This package owns its setup in `openspec/`; the workspace root has no shared OpenSpec configuration for new libs.

From this package directory:

```bash
pnpm run openspec -- --version
pnpm run openspec -- validate fix-git-diagnostic-redaction --strict
```

## License

MIT
