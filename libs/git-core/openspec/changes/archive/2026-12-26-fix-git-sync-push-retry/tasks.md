# Tasks

## 1. Push error mapping

- [x] 1.1 Extend `PushError` with `conflict` and implement the transport-independent remote-advance rejection mapper in `src/errors.ts`; verify `src/contracts.spec.ts` covers structural `PushRejectedError`/`GitPushError` fixtures, conservative message fallbacks, `tag-exists`, `auth` and ordinary network failures.
- [x] 1.2 Route `push()` through the new mapper in `src/sync.ts`; verify direct push tests cover `conflict`, `auth`, `network`, remote-tracking updates and credential-redacted diagnostics.

## 2. Canonical retry and consumer behavior

- [x] 2.1 Implement the single remote-advance retry in `syncRepository`; verify `src/sync.spec.ts` covers success after one rejection, the latest pull result, retry pull conflict, double rejection, exact call counts, and no retry for initial pull, `auth` or ordinary network failures.
- [x] 2.2 Update commit-and-sync coverage for the corrected sync flow; verify `src/commit.spec.ts` proves a retry never repeats the commit phase and every post-commit failure retains `commitCompleted: true`.
- [x] 2.3 Update README sync/push behavior, public error outcomes and examples for the retry and `conflict` result; verify every changed example typechecks or runs as documented.

## 3. Release candidate and mandatory publication stop

- [x] 3.1 Prepare package version `0.1.1` and refresh workspace lockfile metadata only where required; verify the manifest and lockfile diff contain only the intended release metadata.
- [x] 3.2 Run the full `git-core` gate (`build`, `test`, `lint`, `pretty`, `typecheck`) and strict OpenSpec validation; verify every command exits 0 and record actual test counts and results under “Validation evidence”.
- [x] 3.3 Run a plain-Node smoke test against the built ESM artifact for retry success and no-retry network behavior; verify root exports, declarations and credential redaction in the built artifact.
- [x] 3.4 Create and inspect the `0.1.1` tarball with `pnpm pack`; verify its filename, package metadata, ESM/declaration files and absence of tests, fixtures or real secrets, then record the checksum under “Validation evidence”.
- [x] 3.5 Review the complete diff/status and record final evidence; verify only intended `git-core` files changed, no commit or npm publication occurred, and stop for separate explicit publication approval.

## Validation evidence

Recorded during apply on 2026-12-26 (all commands run from `libs/git-core` unless noted).

**Review follow-up (2026-12-26):** independent verification requested two pre-publication corrections — (1) structural `PushRejectedError`/`GitPushError` `data.result.refs` detection is now tested with neutral top-level messages in `src/contracts.spec.ts` so deleting the structural branches cannot go unnoticed, and (2) the literal `not-fast-forward` wording was added to `REMOTE_ADVANCE_WORDING` in `src/errors.ts` with a message-only fixture proving it maps to `conflict`. Tasks 1.1, 3.2, 3.3, 3.4 and 3.5 were reopened because their evidence was invalidated; all evidence in this section was refreshed after the corrections. Review suggestions 3 (nested auth) and 4 (stale archived lot-1 README command) were confirmed non-critical and deliberately left out of scope.

### Task 1.1 — review follow-up corrections (verified)

- `src/errors.ts`: `REMOTE_ADVANCE_WORDING` now includes the literal `not-fast-forward` (equivalent remote-advance wording per the design); no other mapper logic changed.
- `src/contracts.spec.ts`: both structural fixtures accept an optional message override; the structural `PushRejectedError` and `GitPushError` `data.result.refs` tests (and the wrapped-cause assertions) now use the neutral top-level message `push failed`, so only the structural branches can classify them as `conflict`. Added a message-only fixture `new Error('push rejected: not-fast-forward')` → `conflict`. `tag-exists` (neutral and realistic messages), `auth` and ordinary-network no-retry assertions retained.
- Mutation check (scratch copy of the sources, real `src/errors.ts` never modified, verified byte-identical afterward via `cmp` against a backup): deleting the structural branch call made exactly the 3 structural-dependent tests fail (3 failed / 5 passed), proving the strengthened coverage notices structural-branch deletion. Scratch directory removed afterward.
- `pnpm exec vitest run src/contracts.spec.ts`: exit 0, 8/8 tests passed; full suite 73/73.

### Task 3.2 — package gate + strict validation (all exit 0)

- **Post-correction re-run (review follow-up):** after corrections 1 and 2 the entire gate was re-run with every command exiting 0 — `pnpm build`, `pnpm test` (73/73, 5 files), `pnpm lint`, `pnpm typecheck`, `pnpm pretty` (initial run flagged `src/contracts.spec.ts`; fixed with `prettier --write src/contracts.spec.ts`, then tests 73/73 and lint re-verified before the clean check) and `pnpm exec openspec validate fix-git-sync-push-retry --strict` → exit 0, “Change 'fix-git-sync-push-retry' is valid”.
- `pnpm build` (tsup 8.5.1): exit 0 — ESM `dist/index.js` 17.81 KB, DTS `dist/index.d.ts` 9.46 KB.
- `pnpm test` (vitest 4.1.12 run): exit 0 — **5 test files, 73 tests passed, 0 failed**: `src/clone.spec.ts` 13, `src/commit.spec.ts` 15, `src/contracts.spec.ts` 8, `src/sync.spec.ts` 20, `src/write-scheduler.spec.ts` 17.
- `pnpm lint` (eslint): exit 0, no findings.
- `pnpm pretty` (prettier --check): exit 0. Initial run flagged `src/commit.spec.ts`, `src/contracts.spec.ts`, `src/sync.spec.ts`; fixed with `prettier --write` on exactly those three files, then re-ran tests (73/73) and lint (exit 0) before the clean check.
- `pnpm typecheck` (tsc --noEmit): exit 0.
- `pnpm exec openspec validate fix-git-sync-push-retry --strict`: **exit 0 — “Change 'fix-git-sync-push-retry' is valid”**. Initially blocked by unanswered tool-approval prompts (exact error: “Tool approval timed out after 5m: the user did not respond in time”); after the prompts were approved, the validation was re-run firsthand and the **entire gate was re-run fresh with every command exiting 0** (build, test 73/73, lint, pretty, typecheck, strict validate).

### Task 3.3 — plain-Node smoke test (exit 0, re-run after corrections)

`node smoke.mjs` (Node v26.11.1) against the rebuilt `dist/index.js`; identical script re-run after the corrections, placed in the package root and removed afterward. All checks printed ok: root exports present (`GitPort`, `GitError`, `WriteScheduler`, `asPullError`, `asPushError`, `cloneRepository`, `commitChanges`, `commitAndSync`, `emitDiagnostic`, `pullRebase`, `push`, `syncRepository`, `DEFAULT_COMMIT_DELAY_MS` 20000, `DEFAULT_PUSH_DELAY_MS` 60000); retry-success (`{ ok: true, result: 'up-to-date' }` with exactly 2 pushes / 2 fetches after a structural `PushRejectedError` `not-fast-forward`); no-retry-network (`{ ok: false, error: 'network' }` with exactly 1 push / 1 fetch); double-rejection (`{ ok: false, error: 'conflict' }` with exactly 2 pushes / 2 fetches); credential-redaction (serialized diagnostics contain no credential value). Built artifact confirmed to contain the corrected `REMOTE_ADVANCE_WORDING` (including the literal `not-fast-forward`); declarations in `dist/index.d.ts` still export `type PushError = 'conflict' | 'auth' | 'network'` and `declare function asPushError(err: unknown): PushError` from the root.

### Task 3.4 — tarball inspection (re-packed after corrections)

`pnpm pack --pack-destination /tmp/git-core-pack` (previous tarball deleted first) → `/tmp/git-core-pack/anthonypena-git-core-0.1.1.tgz` (19,631 bytes).

- **SHA-256: `cf95c5739f825cd1b0b2b1c07f35405841468895ba85b14bcf28de22ce4aa72f`** (supersedes the pre-correction checksum `1c8c00e985762eeb4a9bba33bc9227a0d7a8188d20af69ef6c33ddb8b31f9035`).
- Contents (6 files, no tests/fixtures/`src/`/`node_modules`): `package/LICENSE`, `package/README.md`, `package/package.json`, `package/dist/index.js`, `package/dist/index.js.map`, `package/dist/index.d.ts`.
- Metadata: `@anthonypena/git-core@0.1.1`, `type: module`, root export maps `types` → `dist/index.d.ts` and `default` → `dist/index.js`.
- `dist/*`, `README.md` members are byte-identical (sha256) to the repo files; `LICENSE` is byte-identical to the workspace-root MIT license; tarball `package.json` differs from the repo manifest only by pnpm-normalized dependency versions (`workspace:`/`catalog:` resolved). The packed `dist/index.js` contains the corrected wording (literal `not-fast-forward` present).
- Secret scan of the packed content: no private keys or real token patterns; only the deliberate `FAKE_TOKEN_NOT_A_SECRET` documentation placeholders in README examples.

### Task 3.5 — final diff/status review (complete, re-done after corrections)

- Full diff reviewed after the post-correction gate re-run: `git status --short` (workspace root) shows modified files are only `libs/git-core/README.md`, `libs/git-core/package.json`, `libs/git-core/src/commit.spec.ts`, `libs/git-core/src/contracts.spec.ts`, `libs/git-core/src/errors.ts`, `libs/git-core/src/sync.spec.ts`, `libs/git-core/src/sync.ts` (7 files, 547 insertions / 21 deletions). Untracked: `libs/git-core/openspec/changes/fix-git-sync-push-retry/` (this change's artifacts) and the pre-existing unrelated `libs/git-expo/` and `libs/git-isomorphic/` (untouched). No scratch files remain (`.mutation-check/` and `smoke.mjs` removed; no tarball in the repo).
- Source diff confirmed scoped to the design plus the two review corrections: `src/errors.ts` adds `PushError.conflict`, the `asPushError` mapper and the literal `not-fast-forward` wording; `src/sync.ts` routes `push()` through the mapper and adds the single remote-advance retry in `syncRepository`; `src/contracts.spec.ts` adds the mapper coverage with neutral-message structural fixtures and the message-only `not-fast-forward` fixture; other spec files are additive coverage; `README.md` documents the retry/`conflict` behavior plus the version bump; `package.json` changes only the version.
- `pnpm-lock.yaml` unchanged (`pnpm install --lockfile-only` → “Already up to date”; no workspace consumer depends on `@anthonypena/git-core`).
- HEAD remains `5041440` — no commit created; no stash entries; no tarball left in the repo; no npm publication has succeeded.
- **Publication stop:** implementation stopped here for separate explicit approval (see “Workflow follow-up” and the publication attempt recorded below).

### Publication attempt — blocked by npm authentication

- Separate explicit user approval was obtained for publishing only `@anthonypena/git-core@0.1.1`; no commit, push or other package publication was authorized.
- The exact validated tarball was submitted with `npm publish /tmp/git-core-pack/anthonypena-git-core-0.1.1.tgz --access public`. The registry rejected the PUT with **E404** (“Not found … or you do not have permission to access it”). No version was published.
- Diagnosis: `npm whoami` returns **E401 Unauthorized** for `https://registry.npmjs.org/-/whoami`; the registry is the expected npmjs registry. `npm view @anthonypena/git-core versions dist-tags --json` still lists only `0.0.0-stage` and `0.1.0`, with `latest` at `0.1.0`.
- **Current blocker:** the user must authenticate to npm with sufficient permission for the `@anthonypena` scope before the exact same tarball can be published. Do not retry until that access changes.

### CI publication — completed successfully

- After the direct-publish authentication blocker, the user specified the repository's CI publication flow and explicitly approved a scoped commit and push. Commit `c0cc769 fix(git-core): retry sync after remote advance` was created with only the seven intended package files and this change's artifacts; it was pushed to `origin/main` together with the already-local commit `5041440`.
- GitHub Actions run **52021771480** (`Auto publish`, head `c0cc7694a29eb7345a97ceefea67f0c07bcfc1ca`) completed with **success**: https://github.com/kuroidoruido/js-libs/actions/runs/52021771480. The release tag `releases/@anthonypena/git-core/0.1.1` points to `c0cc769` on origin, and npm `latest` is now `0.1.1`.
- The registry tarball was downloaded from `https://registry.npmjs.org/@anthonypena/git-core/-/git-core-0.1.1.tgz` and compared with the locally validated artifact. They are **byte-identical**: SHA-256 `cf95c5739f825cd1b0b2b1c07f35405841468895ba85b14bcf28de22ce4aa72f`; registry SHA-1 `5e9b64977cae5deb5a5cda68d845336dbf17ced2` matches `dist.shasum`.
- This section supersedes the earlier authentication-blocker status above. No other package was published by the CI dry-run or release tag inspection.

## Workflow follow-up

- Obtain separate explicit approval before publishing `@anthonypena/git-core@0.1.1` to npm.
- After confirmed registry availability, apply the coordinated `fix-git-sync-push-retry-integration` change in Inku Kami with a clean `npm ci` and the full application gate.
- Review, verify and archive the coordinated package and application changes only after their respective evidence is complete.
- Validate real isomorphic-git rejection payloads during the lot-2 adapter integration tests.
