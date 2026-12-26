# Tasks

## 1. Package scaffold and local OpenSpec

- [x] 1.1 Create `package.json` for `@anthonypena/git-core` version `0.1.0` with ESM root exports, `sideEffects: false`, build/test/typecheck/lint/pretty/openspec scripts, and local `@fission-ai/openspec` `2.3.x` devDependency; verify `pnpm install` succeeds, `pnpm --filter @anthonypena/git-core exec openspec --version` reports 2.3.x, and the workspace-root manifest is unchanged.
- [x] 1.2 Add strict TypeScript, tsup, ESLint and Prettier configuration plus `src/index.ts`, following local lib conventions while externalizing `@anthonypena/*`; verify `pnpm --filter @anthonypena/git-core typecheck` and `pnpm --filter @anthonypena/git-core build` succeed.
- [x] 1.3 Create `README.md` with experimental `0.1.0` status, npm and local `file://`/`npm link` installation, limits, validation commands and local OpenSpec location; verify every required heading is present and the documented scripts match `package.json`, leaving API sections to be completed with their implementation groups.

## 2. Framework-independent contracts

- [x] 2.1 Implement the core `GitPort`, repository option types, credentials/ref/commit/status types, Git errors and outcomes, and structured diagnostic observer without Angular, Expo, React Native, isomorphic-git or console logging; verify typecheck and colocated contract tests covering error mapping and a plain-Node import with a fake port.

## 3. Clone workflow

- [x] 3.1 Implement `cloneRepository` with explicit reset, credentials, remote and namespace options, default-branch discovery/fallbacks, empty-repository rejection, manual full-branch clone steps and outcome mapping; port the clone characterization tests and verify `pnpm --filter @anthonypena/git-core test -- src/clone.spec.ts` passes.
- [x] 3.2 Add clone tests for custom remote/namespace propagation and fake-token redaction, and document the clone API, errors and a runnable fake-port example in `README.md`; verify the targeted tests and example typecheck pass and serialized diagnostics contain no token.

## 4. Sync and commit workflows

- [x] 4.1 Implement `pullRebase`, `push` and `syncRepository`, preserving up-to-date/fast-forward/rebased results, FETCH_HEAD fallback, oldest-first replay, remote-tracking updates and exactly one push attempt without automatic retry; port the sync characterization tests and verify `pnpm --filter @anthonypena/git-core test -- src/sync.spec.ts` passes.
- [x] 4.2 Implement `commitChanges` and `commitAndSync` with root-path filtering, additions/deletions/already-staged rows, caller message/author, no-op handling and accurate `commitCompleted` outcomes; port the commit characterization tests and verify `pnpm --filter @anthonypena/git-core test -- src/commit.spec.ts` passes.
- [x] 4.3 Add cross-workflow tests for custom root/author/remote identity and sync diagnostic token redaction, and complete the README sync/commit API and error documentation; verify the targeted tests and documented example pass.

## 5. Local-first write scheduler

- [x] 5.1 Implement `WriteScheduler` with per-instance state, injectable timing, configurable commit/push delays, plain pending/deadline reads and state callbacks; port the burst, debounce-reset, push-delay, refresh and deadline tests with fake timers and verify `pnpm --filter @anthonypena/git-core test -- src/write-scheduler.spec.ts` passes.
- [x] 5.2 Complete failed-batch restoration, immediate flush, thrown-failure, post-commit no-duplicate and independent two-repository behavior; port the remaining scheduler characterization tests and verify the full scheduler spec passes without Angular signals.
- [x] 5.3 Document scheduler construction, timing and diagnostic ports, state observation, flush semantics, a runnable example and current limits in `README.md`; verify the example typechecks or runs in its colocated test and all README-required sections are complete.

## 6. Integrated package validation

- [x] 6.1 Finalize the root public exports and smoke-test the built ESM artifact in plain Node with a fake port; verify the build and import succeed, declarations are emitted, and package source/manifests contain no forbidden runtime import or internal runtime dependency.
- [x] 6.2 Run `pnpm --filter @anthonypena/git-core build`, `test`, `lint`, `pretty` and `typecheck`; verify every command exits 0 and record the actual results under “Validation evidence”.
- [x] 6.3 Create a tarball with `pnpm pack --pack-destination /tmp` and inspect its contents; verify the README, package metadata, ESM files and declarations are present, no test fixture or real secret is included, and no npm publication command is run.
- [x] 6.4 Run `pnpm --filter @anthonypena/git-core exec openspec validate lot-1-git-core --strict` and review the complete diff/status; verify validation passes, only intended `libs/git-core` files changed, `ninja-devtools` is untouched, and no commit was created, recording the evidence under “Validation evidence”.

## Validation evidence

- 6.1: `pnpm --filter @anthonypena/git-core build` emitted `dist/index.js` and `dist/index.d.ts`; `node /tmp/git-core-smoke.mjs` passed with a fake port and verified the root runtime exports. Source/manifest scans found no forbidden runtime import or internal runtime dependency.
- 6.2: from the `js-libs` workspace root, `build`, `test`, `lint`, `pretty` and `typecheck` each exited 0 after routine ESLint/Prettier cleanup. The full test run passed 5 files and 54 tests; Prettier reported all matched files formatted.
- 6.3: `pnpm pack --pack-destination /tmp` created `/tmp/anthonypena-git-core-0.1.0.tgz`. Its six entries are `LICENSE`, `README.md`, `package.json`, `dist/index.js`, `dist/index.js.map` and `dist/index.d.ts`, with no test or fixture and no real secret. Metadata and ESM/declaration exports were inspected; pnpm normalized `workspace:`/`catalog:` development versions. README, license and dist checksums match the local artifacts, whose runtime scan found no fake token or recognized secret material. No npm publication command was run.
- 6.4: `pnpm --filter @anthonypena/git-core exec openspec validate lot-1-git-core --strict` passed. A complete status/diff review, including an independent read-only review of all 28 new files and the full lockfile diff, found only the intended `libs/git-core/` package and `pnpm-lock.yaml` update. The root manifest hash is unchanged, `ninja-devtools` has no status/diff entries, nothing is staged, and HEAD remains `0fc00f25184494d81ee3a7d1058d62edd33d2f18` with no new reflog commit. The lockfile also contains automatic pnpm peer/deprecation metadata refreshes without changing other package versions. No commit or publication was performed.

- Post-verification fixes: commit-phase diagnostics now receive credential secrets from `commitAndSync` and have a fake-token regression test; `GitPort.log` documents the newest-first order required by `src/sync.ts`; `design.md` clarifies that only token values are forbidden and `hasToken` is boolean; failed debounced push diagnostics use `info` like Inku Kami. The full gate was rerun successfully: build, test (5 files, 55 tests), lint, pretty and typecheck all exited 0, strict OpenSpec validation passed, and the plain-Node ESM smoke test passed. The tarball was regenerated after these fixes; its six entries match the final local artifacts, with no tests or fixtures and no new fake token in the runtime scan.

## Workflow follow-up

- Consume the built package from Inku Kami through `file://` or `npm link` in the separate `lot-1-git-core-integration` change and run the local application gate.
- Stop before final manifest changes and archive. After separate explicit publication approval, publish `0.1.0`, pin that exact version in Inku Kami, update the lockfile and require a clean `npm ci` plus the full application gate.
- Review, verify and archive both changes only after that publication-gated evidence is recorded, then check lot-1 deliverables in `PLAN.md`.
- Handle the existing Inku Kami push-retry spec/code discrepancy in a separate corrective change; do not add a retry in this refactor.
- Do not create a commit or publish the package without separate explicit approval.
