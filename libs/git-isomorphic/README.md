# @anthonypena/git-isomorphic

**Experimental — version `0.2.0`.** The API and behavior contracts may change while the package is evaluated in consuming applications.

Framework-independent [isomorphic-git](https://isomorphic-git.org/) primitives implementing the `@anthonypena/git-core` `GitPort`, plus generic worktree listing, path-filtered history, port-boundary error mapping and redacted HTTP diagnostics. Every repository identity (filesystem, HTTP client, `dir`, `gitdir`, default remote name, diagnostic namespace) is injected by the caller; nothing is hardcoded to an application.

## Installation

### npm

After an explicitly approved publication:

```bash
npm install @anthonypena/git-isomorphic
```

No publication is performed by the current change.

### Local `file://` or `npm link`

From the consuming application, replace `/path/to/js-libs` with the local workspace path:

```bash
npm install --no-save file:///path/to/js-libs/libs/git-isomorphic
# or
npm link /path/to/js-libs/libs/git-isomorphic
```

Rebuild and reinstall or relink after every package change.

## Import and example

### Compose the port with fake filesystem/HTTP clients

```ts
import {
  createGitPort,
  createTracedHttp,
  toGitError,
  type GitFsClient,
  type HttpClient,
} from '@anthonypena/git-isomorphic';

// A fake promises-style filesystem: every path is missing (ENOENT).
const enoent = () =>
  Object.assign(new Error('ENOENT: no such file or directory'), {
    code: 'ENOENT',
  });
const fakeFs: GitFsClient = {
  promises: {
    readFile: async () => {
      throw enoent();
    },
    writeFile: async () => {},
    unlink: async () => {},
    readdir: async () => [],
    mkdir: async () => {},
    rmdir: async () => {},
    stat: async () => {
      throw enoent();
    },
    lstat: async () => {
      throw enoent();
    },
  },
};

// A fake HTTP client serving one canned Smart HTTP ref advertisement.
const OID = '0123456789abcdef0123456789abcdef01234567';
const pktLine = (payload: string) =>
  (payload.length + 4).toString(16).padStart(4, '0') + payload;
const advertisement =
  pktLine('# service=git-upload-pack\n') +
  '0000' +
  pktLine(`${OID} HEAD\0multi_ack symref=HEAD:refs/heads/main\n`) +
  pktLine(`${OID} refs/heads/main\n`) +
  '0000';
const fakeHttp: HttpClient = {
  request: async (req) => ({
    url: req.url,
    statusCode: 200,
    statusMessage: 'OK',
    headers: {
      'content-type': 'application/x-git-upload-pack-advertisement',
    },
    body: (async function* () {
      yield new TextEncoder().encode(advertisement);
    })(),
  }),
};

// Compose the traced HTTP wrapper, then the port, with caller-owned identity.
const entries: string[] = [];
const diagnostics = {
  emit: (entry: { namespace: string; scope: string; message: string }) =>
    entries.push(`${entry.namespace} ${entry.scope} ${entry.message}`),
};
const port = createGitPort({
  fs: fakeFs,
  http: createTracedHttp({ http: fakeHttp, namespace: 'docs', diagnostics }),
  dir: '/tmp/docs/work',
  gitdir: '/tmp/docs/repo.git',
  remoteName: 'upstream',
  namespace: 'docs',
  diagnostics,
});

// Remote discovery runs against the fake HTTP client.
console.log(
  await port.listServerRefs('https://example.invalid/docs.git', {
    username: 'fixture',
    password: 'FAKE_TOKEN_NOT_A_SECRET',
  }),
);
// [{ ref: 'HEAD', oid: OID }, { ref: 'refs/heads/main', oid: OID }]
console.log(entries); // ['docs git.http info/refs']

// Nullable lookups normalize a missing local repository to null.
console.log(await port.resolveRefOrNull('refs/heads/main')); // null

// Non-nullable primitives surface a git-core GitError with the raw cause.
try {
  await port.listWorkFiles();
} catch (err) {
  console.log((err as Error).name); // 'GitError'
}

// Raw transport failures map onto git-core GitError values.
const mapped = toGitError(
  Object.assign(new Error('fixture forbidden'), { data: { statusCode: 403 } }),
);
console.log(mapped.kind, mapped.message); // 'auth' 'fixture forbidden'
```

This example runs in `src/readme-example.spec.ts`. Every value — filesystem, HTTP client, `dir`, `gitdir`, remote name, namespace — is supplied by the caller; no Inku Kami path, identity or logger is referenced.

## Public API

### `createGitPort(options)`

Creates an `IsomorphicGitPort` — the `@anthonypena/git-core` `GitPort` plus `listWorkFiles()` and `logPath(ref, pathPrefix)`. No singleton is exported; composition and lifetime belong to the consumer. Options:

- `fs` — a promises-style filesystem structurally compatible with isomorphic-git (`GitFsClient`; assignable to isomorphic-git's own `FsClient`, so Expo, Node or React Native filesystems compose without `as never` casts). An optional `withDiagnosticSecrets(secrets)` seam returns an operation-scoped client for redacting filesystem diagnostics without shared mutable credential state.
- `http` — the HTTP client used by every remote operation, typically `createTracedHttp(...)` around a platform client. The traced client exposes the same operation-scoped `withDiagnosticSecrets(secrets)` seam.
- `dir` / `gitdir` — the worktree and Git directories passed to every **repository-local** isomorphic-git call (omitting `gitdir` silently reads `dir/.git`); `listServerRefs` is HTTP-only and takes neither.
- `remoteName` — the default remote; per-call `{ remoteName }` options on `addRemote`, `fetch` and `push` override it for that operation only.
- `namespace` / `diagnostics?` — the diagnostic namespace and optional observer receiving one sanitized error entry per failed operation.

### Primitives

Every repository-local `GitPort` primitive is implemented over isomorphic-git with both `dir` and `gitdir` always passed (`listServerRefs` is the exception: it is HTTP-only and takes no repository directories): `listServerRefs` (protocol v1), `initRepo`, `addRemote`, `fetch` (`singleBranch: true`; `tags` omitted only when the caller omitted it), `push`, `listRefs`, `resolveRef`, `resolveRefOrNull` (the one explicitly nullable lookup), `writeRef` (symbolic/force options pass through), `checkout` (forced), `currentBranch` (missing value normalizes to `null`; failures still surface), `findMergeBase`, `log` (newest-first, timestamps in milliseconds, trimmed messages), `cherryPick`, `statusMatrix`, `addFile`, `removeFile` and `commit`. For `cherryPick`, an explicit repository `user.name` leaves committer resolution to isomorphic-git. When `user.name` is `undefined`, the port reads the original commit and supplies only its committer name plus the configured `user.email`, or the original email when none is configured. Original timestamp and timezone are not reused, so replay metadata is fresh; explicit empty values are preserved.

The package adds:

- `listWorkFiles()` — checked-out worktree files as repository-relative paths.
- `logPath(ref, pathPrefix)` — path-filtered history; one trailing slash is stripped from a nonempty prefix and an empty prefix omits the underlying `filepath` filter.

Authentication callbacks return exactly the caller-supplied username and password for that operation; credential values are never logged or persisted.

### `createTracedHttp(options)`

Wraps a supplied HTTP client (`{ http, namespace, diagnostics? }`) and returns a `TracedHttpClient`. It emits one structured diagnostic entry — URL, status, byte count and a body preview bounded to 120 latin1 characters — after a ref advertisement (`info/refs`) or upload-pack POST completes. `withDiagnosticSecrets(secrets)` returns a lightweight scoped client whose URL, error and body-preview diagnostics redact those values; `createGitPort` applies this scope automatically for each credential-bearing operation, so concurrent operations do not share secrets. Unrelated requests pass through unchanged, sync and async bodies are both adapted, and an early-terminated body delegates `return()` (forwarding its argument and the underlying result) without emitting a completion entry; a completion latch prevents duplicate entries when `next()` is called again after completion. The traced body is a real `AsyncIterableIterator` (direct `next()`, `[Symbol.asyncIterator]()`, forwarded `return()`/`throw()`). URL userinfo and sensitive query values are removed, authentication headers are never logged, and `Buffer` is imported explicitly from `buffer`. URLs fail closed: real isomorphic-git request URLs are absolute, so any input that is not absolute or cannot be parsed is replaced with `[redacted-url]` rather than echoed — there is no raw-URL fallback.

### `toGitError(err)`

Maps a raw isomorphic-git/filesystem/network failure onto a `git-core` `GitError` (see [Errors](#errors)).

### Structural types

`GitFsClient`, `GitFsFunction`, `GitPortFactoryOptions`, `IsomorphicGitPort`, `TracedHttpOptions`, `TracedHttpClient` and the re-exported isomorphic-git HTTP types `HttpClient`, `GitHttpRequest` and `GitHttpResponse` are exported from the package root.

## Errors

### Port-boundary error mapping

Every primitive runs through one operation wrapper: a raw isomorphic-git, filesystem or network failure is converted exactly once into a `git-core` `GitError` with a stable `kind`, the raw `message` and the raw error preserved as `cause`:

- HTTP 401/403 (in `data.statusCode` or `code`) always map to `auth`, even when the message mentions a conflict;
- a message matching `/conflict/i` (for example a cherry-pick merge conflict) maps to `conflict`, winning over non-auth status-based mappings;
- 404 maps to `not-found`, any other numeric status to `network`;
- recognized transport failure messages (`Network request failed`, `Failed to fetch`, `ECONN…`, `ENOTFOUND`, `EAI_AGAIN`) map to `network`;
- everything else maps to `internal`.

Only the explicitly nullable lookups swallow errors: `resolveRefOrNull` returns `null` on any resolution failure, and `currentBranch` normalizes a missing value to `null`. Every other primitive surfaces its `GitError` — an unexpected failure is never converted into a nullable result.

Because the raw error rides along as `cause`, structured remote-rejection payloads stay classifiable by the `git-core` retry mappers through the cause chain:

```ts
import { asPullError, asPushError } from '@anthonypena/git-core';
import { toGitError } from '@anthonypena/git-isomorphic';

// A structured non-fast-forward rejection…
const rejected = toGitError(
  Object.assign(
    new Error('Push rejected because it was not a simple fast-forward.'),
    {
      name: 'PushRejectedError',
      code: 'PushRejectedError',
      data: { reason: 'not-fast-forward' },
    },
  ),
);
console.log(asPushError(rejected)); // 'conflict'

// …and a failed remote ref update inside a GitPushError-style payload.
const refsFailed = toGitError(
  Object.assign(new Error('fixture push failed'), {
    name: 'GitPushError',
    data: {
      result: {
        refs: { 'refs/heads/main': { ok: false, error: 'non-fast-forward' } },
      },
    },
  }),
);
console.log(asPushError(refsFailed)); // 'conflict'
console.log(
  asPushError(
    toGitError(
      Object.assign(new Error('denied'), { data: { statusCode: 403 } }),
    ),
  ),
); // 'auth'
console.log(
  asPullError(
    toGitError(new Error('Automatic merge failed: conflict in a.md')),
  ),
); // 'conflict'
```

These mappings run in `src/errors.spec.ts`.

### HTTP diagnostics

`createTracedHttp` emits one `git-core` structured entry per completed ref advertisement or upload-pack POST, through the injected observer and namespace — no application logger is required:

```ts
const entries: string[] = [];
const http = createTracedHttp({
  http: platformHttpClient,
  namespace: 'docs',
  diagnostics: {
    emit: (entry) =>
      entries.push(`${entry.namespace} ${entry.scope} ${entry.message}`),
  },
});
// After a traced response body completes:
// entries === ['docs git.http info/refs'] (or 'docs git.http upload-pack POST')
// entry.details === { url, status, bytes, head } with head capped at 120 latin1 characters.
```

Unrelated requests and missing bodies pass through unchanged; sync and async bodies are both adapted; an early-terminated body delegates `return()` without emitting a completion entry. These behaviors run in `src/http-traced.spec.ts`.

### Credential limits

- Credentials are supplied only to the requested authentication callback, which returns exactly the caller-supplied username and password for that operation.
- Credential values are never logged or persisted. Emitted diagnostics contain no credential value: **both** the supplied username and the password/token are passed as redaction secrets, so serialized failure diagnostics contain neither value (empty values are filtered out), URL userinfo and sensitive query values (`token`, `password`, `secret`, `authorization`, `credential`, `key`, `sig`) are removed or replaced with `[redacted]`, and authentication headers are never inspected. At most a boolean token-presence flag survives sanitization.
- For each credential-bearing operation, the port creates operation-scoped filesystem and HTTP clients when those clients expose `withDiagnosticSecrets`. This redacts filesystem error messages/paths and HTTP response previews as well as the port's own failure entry, without a mutable global secret or cross-talk between concurrent operations. The scoped clients share the underlying I/O and are temporary operation fixtures, not credential storage.
- Scope note: this guarantee covers the diagnostics this package emits (port failure entries, scoped filesystem entries and HTTP trace entries). Workflow diagnostics emitted by `@anthonypena/git-core` itself are governed by core's own contract and are not redefined here.
- Secure credential storage remains a consumer responsibility.

### Consumer runtime prerequisites

- The package imports `Buffer` explicitly from `buffer` and never assumes Node globals, an application logger or a mobile runtime.
- React Native/Metro consumers may still need their own level shims for isomorphic-git itself (for example a `Buffer` global or stream polyfills); those remain consumer-level prerequisites and are validated in the consumer's own gate, not here.
- Real interoperability tests require the system Git (`git http-backend`) on the host; see [Build and validation](#build-and-validation).

## Dependencies

- Runtime dependencies: `@anthonypena/git-core`, `isomorphic-git` and `buffer` (the explicit `Buffer` import used by HTTP tracing).
- Internal runtime dependencies: `@anthonypena/git-core` only.
- No Angular, Expo, React Native or application-module import exists in the source or the manifest.
- Development tooling follows the workspace TypeScript, tsup, ESLint, Prettier and Vitest conventions.
- OpenSpec is declared locally as `@fission-ai/openspec` `~2.3.0`, not at the workspace root.

## Supported platforms and limits

- Plain TypeScript on Node.js `>=20`, published as ESM with declarations.
- The caller supplies the filesystem, HTTP client, worktree directory (`dir`), Git directory (`gitdir`), default remote name and diagnostic namespace; per-call `remoteName` options override the default remote.
- Expo sandbox layout, secure credential storage, directory creation/deletion helpers and UTF-8 worktree file reads/writes remain in the consumer (for example `@anthonypena/git-expo`), not in this package.
- Credential values are supplied only to the requested authentication callback and are never logged or persisted; diagnostics contain no credential value.
- Real interoperability tests require the system Git (`git http-backend`) on the host; they use a disposable localhost remote and never touch the external network or real credentials.
- npm publication and native builds are out of scope and remain separately approved gates.

## Build and validation

From the `js-libs` workspace root:

```bash
pnpm --filter @anthonypena/git-isomorphic build
pnpm --filter @anthonypena/git-isomorphic test
pnpm --filter @anthonypena/git-isomorphic test:node
pnpm --filter @anthonypena/git-isomorphic test:integration
pnpm --filter @anthonypena/git-isomorphic typecheck
pnpm --filter @anthonypena/git-isomorphic lint
pnpm --filter @anthonypena/git-isomorphic pretty
```

`test` runs the mocked characterization tests and the real local Smart HTTP integration tests, then `test:node`, which rebuilds and executes `scripts/smoke-node.mjs` against the built ESM and declarations in plain Node. `test:integration` runs only the integration layer (`vitest run src/integration`).

The stdin regression suite uses Vitest `describe.each` to run all five cases 10 times (**50 tests**), with isolated fixtures and cleanup for every repetition. This is a native test declaration, not a shell loop or Vitest retry flag. The plain-Node smoke is a permanent default-test gate; run it independently with `test:node`.

### Real interoperability tests

The integration layer starts a disposable Smart HTTP remote per test: a temporary bare repository seeded with one commit, served by `git http-backend` behind a local CGI gateway on an ephemeral `127.0.0.1` port, plus a seed repository that advances the remote with the system Git CLI. It exercises real clone/fetch/push round trips, divergent-history rebases without repository user configuration, a conflicting edit with automatic pre-pull branch/worktree restoration, and the remote-advance retry through this package and `@anthonypena/git-core`.

Limits and prerequisites:

- Requires the system Git (`git http-backend`) on the host; the suite fails fast with a clear message when it is missing.
- Loopback only: no external network and no developer credential is used; credentials in the tests are dummy values the fixture never challenges.
- Every test cleans up its server, sockets and temporary repositories, including on startup failure.
- Divergent fixtures do not configure repo-local `user.name` or `user.email`; mocked unit tests separately pin explicit-configuration priority, empty values and fresh fallback metadata.

## OpenSpec

This package owns its setup in `openspec/`; the workspace root has no shared OpenSpec configuration for new libs.

From this package directory:

```bash
pnpm run openspec -- --version
pnpm run openspec -- validate lot-2-git-isomorphic --strict
```

## License

MIT
