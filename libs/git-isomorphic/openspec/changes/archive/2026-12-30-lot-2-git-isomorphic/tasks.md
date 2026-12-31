# Tasks

## 1. Package scaffold

- [x] 1.1 Create the `@anthonypena/git-isomorphic@0.1.0` ESM manifest with root exports, build/test/typecheck/lint/pretty/OpenSpec scripts, limited runtime dependencies and the shared local tooling; verify `pnpm install` succeeds and the existing local OpenSpec root remains usable.
- [x] 1.2 Add strict TypeScript, tsup, Vitest, ESLint and Prettier configuration plus the public entry point; verify typecheck and build succeed with shared `@anthonypena/*` imports externalized.
- [x] 1.3 Create the README skeleton with experimental `0.1.0` status, npm/local installation, limits, validation commands and local OpenSpec location; verify required headings and documented scripts match the manifest.

## 2. Primitive port factory

- [x] 2.1 Implement the structural filesystem/HTTP types, factory options and central operation wrapper with injected `dir`, `gitdir`, default remote and per-call overrides; verify mocked tests cover custom identity, every primitive's `dir`+`gitdir`, and remote override behavior.
- [x] 2.2 Implement the core remote, repository, ref, checkout and branch primitives; verify ported tests cover protocol v1, single-branch fetch, omitted/explicit tags, auth callbacks, symbolic/force ref writes, forced checkout and nullable lookups.
- [x] 2.3 Implement history, path-filtered history, worktree listing, status and commit primitives; verify ported tests cover newest-first mapping, milliseconds, trimmed messages, prefix normalization, empty-prefix omission and repository-relative files.
- [x] 2.4 Complete README factory/configuration and primitive API documentation with a runnable fake-filesystem/HTTP example; verify the example typechecks or runs and contains no Inku Kami default.

## 3. Error mapping and HTTP diagnostics

- [x] 3.1 Implement the package-owned raw-error mapper targeting `git-core` `GitError`; verify tests cover auth/not-found/network/internal mapping, message/cause preservation, structured `PushRejectedError` and `GitPushError` payloads, unexpected failures, and classification by the corrected core retry mapper.
- [x] 3.2 Implement the injectable traced HTTP wrapper with explicit `Buffer` import and sanitized diagnostics; verify ported tests cover completion-only entries, bounded previews, unrelated passthrough, sync/async bodies, early return and credential redaction.
- [x] 3.3 Document error outcomes, HTTP diagnostics, credential limits and remaining consumer runtime prerequisites in README; verify examples run and source/manifests contain no application logger or forbidden runtime import.

## 4. Real Node interoperability

- [x] 4.1 Add a disposable local Smart HTTP remote fixture with temporary repositories, ephemeral localhost port and guaranteed cleanup; verify it starts/stops without external network or developer credentials and document the system Git prerequisite.
- [x] 4.2 Add real clone/fetch/push round-trip integration tests through the package and `git-core`; verify the remote receives the pushed commit and local/remote refs remain consistent.
- [x] 4.3 Add real divergent-history, rebase-conflict and remote-advance retry integration tests; verify expected success or conflict outcomes, structured rejection classification and repository integrity, and update README with the integration-test command and limits.

## 5. Integrated package gate and publication stop

- [x] 5.1 Run the full package gate (`build`, `test`, `lint`, `pretty`, `typecheck`) and strict OpenSpec validation; verify every command exits 0 and record actual mocked/integration test counts under “Validation evidence”.
- [x] 5.2 Run a plain-Node import smoke test against built ESM with fake filesystem/HTTP clients; verify root exports, declarations and absence of Angular, Expo, React Native or application-module imports.
- [x] 5.3 Create and inspect the `0.1.0` tarball with `pnpm pack`; verify normalized dependency versions, manifest/exports, ESM/declarations, absence of tests/fixtures/real secrets, and record the checksum under “Validation evidence”.
- [x] 5.4 Review the complete diff/status and record final evidence; verify only intended `git-isomorphic` and workspace metadata files changed, Inku Kami is untouched, no commit/publication occurred, and stop for separate approval.

## Validation evidence

Recorded during apply on 2026-12-26/27 (UTC). Gate commands run from the `js-libs` workspace root; OpenSpec commands from the package directory. Counts and checksums below are from the final re-run after the independent-verification corrections.

### Corrections after independent verification

Five warnings were resolved by reopening the affected tasks and re-completing them only after verification:

1. **Credential confidentiality (strict delta kept, not narrowed).** The port boundary now passes BOTH the supplied username and the password/token as redaction secrets (`secretsOf` in `src/port.ts`, empty values filtered) instead of only the password. `src/port.spec.ts` proves serialized failure diagnostics contain neither value while auth callbacks still receive the exact caller-supplied credentials. README credential limits now state the strict boundary and scope it precisely to this package's own diagnostics (core workflow diagnostics are governed by core's own contract, not redefined here).
2. **`sanitizeUrl` fails closed** (`src/http-traced.ts`): unparseable input becomes `[redacted-url]`; relative/protocol-relative URLs are resolved against a dummy origin and only their redacted path+query are kept — the original sensitive string is never echoed after a parse failure. Malformed, relative-query and protocol-relative-userinfo tests in `src/http-traced.spec.ts`; fallback documented in README.
3. **Real `AsyncIterableIterator` traced body** (`traceBody` in `src/http-traced.ts`): direct `next()`, `[Symbol.asyncIterator]()` returning itself, `return()`/`throw()` forward their arguments and the underlying results, the double cast is removed, and a completion latch prevents duplicate entries on repeated post-completion `next()`. New tests: direct-next, nondefault-return (async + sync), repeated-completion latch, throw forwarding and fallback.
4. **Failure-atomic, retryable fixture cleanup** (`src/integration/smart-http-fixture.ts`): spawned CGI children are tracked and terminated on stop (SIGTERM, 5 s timeout then SIGKILL); `stopped` latches only after a fully successful cleanup; every step is attempted with failures aggregated into an `AggregateError`; both integration `afterEach` hooks use `Promise.allSettled` so fixture and work-root cleanup both run. Failure-injection coverage in `src/integration/cleanup.spec.ts` (remove-root, server-close, kill-child with a hung child) proves aggregation, retryability, and that no process or temporary directory is left behind.
5. **Strengthened real conflict test** (`src/integration/divergent.spec.ts`): captures the pre-pull local OID, proves it remains readable via `log(localOid)`, asserts the observed branch/ref and index/worktree state (clean at the remote tip for this isomorphic-git version), and demonstrates a clean abort (forced checkout) plus a restore/retry path via the captured OID.

Review suggestions also addressed: README now says `dir`+`gitdir` on every repository-local primitive and clarifies HTTP-only `listServerRefs`; `src/port.spec.ts` adds rejected `currentBranch()` and `resolveRef()` tests; the final-status evidence below was refreshed with fresh git and registry facts.

A targeted re-review found three remaining edge-case warnings, resolved the same way (reopen, fix, re-verify):

6. **URL fail-closed fallback tightened** (`src/http-traced.ts`): the dummy-origin parsing fallback is removed entirely — every non-absolute or unparseable input now returns `[redacted-url]` with no rawUrl fallback, because real isomorphic-git request URLs are absolute. `src/http-traced.spec.ts` adds clean relative and clean protocol-relative cases alongside the sensitive/malformed ones; README aligned.
7. **Early-termination latch** (`traceBody` in `src/http-traced.ts`): termination is latched when `return()`/`throw()` BEGINS, before delegating, so `return()`→`next()` and `throw()`→`next()` can never emit a late completion entry — including when the underlying method rethrows. Arguments and underlying results/errors are still forwarded unchanged. New tests use real async generators for both sequences; the repeated-post-completion latch tests are retained.
8. **CGI cleanup race and safety net** (`src/integration/smart-http-fixture.ts`): stop() now sets a `stopping` flag (handlers check it before spawning), quiesces the server, terminates current children, drains pending handlers with a bounded wait (children are killed first so handlers cannot deadlock it), then re-checks and terminates late-registered children before root removal and latching. Test-only `delaySpawn` hook ('before-check'/'after-check') plus `activeHandlers`/`spawnedChildren` counters give deterministic coverage in `src/integration/cleanup.spec.ts`: the quiesce flag prevents spawns, and the safety net terminates a child that registers late. `cleanup.spec.ts` also gained a tracked afterEach teardown so an assertion failure cannot leak servers, children or temp roots; the roundtrip/divergent `Promise.allSettled` hooks are preserved.
9. **README overclaim fixed**: the `dir`/`gitdir` option bullet (and the matching `src/port.ts` option docs) now claim both directories only for repository-local primitives, with HTTP-only `listServerRefs` exempted consistently.

A final test-evidence review found the delayed-spawn cleanup tests still relied on fixed sleeps (300 ms fixture / 150 ms test). Replaced with explicit deferred phase handshakes — no sleeps, no polling:

10. **Deterministic phase handshakes** (`src/integration/smart-http-fixture.ts`): new test-only `PhaseGate` class and `hooks` option exposing `beforeQuiesceCheck` (handler pause before the quiesce check), `afterQuiesceCheck` (handler pause after it), `afterFirstKillPass` (stop() pause after the first kill pass) and `afterChildRegistered` (signal immediately after `children.add(tracked)`). The fixed `SPAWN_DELAY_MS`/`delaySpawn` mechanism is removed. `src/integration/cleanup.spec.ts` rewrote both race tests as pure handshakes: the before-check test waits for `beforeQuiesceCheck.reached`, starts stop() (stopping set synchronously), then releases the handler and proves `spawnedChildren === 0` with completed cleanup; the late-child test waits for `afterQuiesceCheck.reached`, starts stop(), waits for `afterFirstKillPass.reached` while stop is paused, releases the handler, waits for `afterChildRegistered.reached`, and only then releases stop to drain/re-check/kill — proving `spawnedChildren === 1`, `activeChildren === 0`, `activeHandlers === 0` and root removal. The kill-child test now also uses the `afterChildRegistered` handshake instead of polling. **Stability evidence: 10 consecutive cleanup-suite runs, 10/10 exit 0 (6/6 tests each).** All hooks are fixture/test-local; no public package API or spec change.

### 5.1 Package gate and strict OpenSpec validation (final re-run)

- `pnpm --filter @anthonypena/git-isomorphic build` — exit 0 (tsup ESM `dist/index.js` + `dist/index.d.ts`; `@anthonypena/*`, `isomorphic-git` and `buffer` imports externalized).
- `pnpm --filter @anthonypena/git-isomorphic test` — exit 0, 7 files / 63 tests: 52 mocked characterization tests (`src/port.spec.ts` 18, `src/errors.spec.ts` 11, `src/http-traced.spec.ts` 21, `src/readme-example.spec.ts` 2) + 11 real local Smart HTTP integration tests (`src/integration/roundtrip.spec.ts` 2, `src/integration/divergent.spec.ts` 3, `src/integration/cleanup.spec.ts` 6).
- `pnpm --filter @anthonypena/git-isomorphic typecheck` — exit 0 (`tsc --noEmit`, strict; spec and fixture files included).
- `pnpm --filter @anthonypena/git-isomorphic lint` — exit 0.
- `pnpm --filter @anthonypena/git-isomorphic pretty` — exit 0.
- `pnpm exec openspec validate lot-2-git-isomorphic --strict` — exit 0, "Change 'lot-2-git-isomorphic' is valid".

### 5.2 Plain-Node built-ESM smoke test (re-verified after corrections)

- `node scripts/smoke-node.mjs` (plain Node v26.11.1, no test runner, after `pnpm build`) — exit 0, "smoke ok: root exports, declarations, plain-Node fake-client composition, no forbidden imports".
- Verified root exports `createGitPort` / `createTracedHttp` / `toGitError`, declarations in `dist/index.d.ts`, and a live fake-filesystem/HTTP composition (`resolveRefOrNull` → `null`, `toGitError` 403 → `auth`).
- Built-output import allowlist holds: `dist/index.js` imports only `@anthonypena/git-core`, `buffer` and `isomorphic-git`; no Angular, Expo, React Native or application-module reference in `dist/index.js` or `dist/index.d.ts`.

### 5.3 Tarball creation and inspection (final re-run)

- `pnpm pack` (package directory) — produced `anthonypena-git-isomorphic-0.1.0.tgz` (17 693 bytes).
- **SHA-256:** `38d9fc871eb0e28d3fd76aee70c7dd8529da7bbb82da73c72d7fc742f131adf8` (tarball removed after inspection; regenerable with `pnpm pack`). Re-verified after the handshake rework: the checksum is intentionally unchanged because that round touched only `src/integration/*` test files, which `files: ["dist"]` excludes — packed inputs (dist sources, manifest, README, LICENSE) were byte-identical (confirmed by mtime and content checks; dist contains the termination latch and no test hooks).
- Contents: `package/dist/index.js`, `package/dist/index.js.map`, `package/dist/index.d.ts`, `package/package.json`, `package/README.md`, `package/LICENSE` (workspace-root MIT, auto-included by pnpm) — no `src/`, no spec/fixture/integration/script files, no `openspec/`.
- Normalized dependency versions in the packed manifest: `@anthonypena/git-core` `0.1.1` (exact registry version, no `workspace:` range), `buffer` `^6.0.3`, `isomorphic-git` `^1.45.3`; devDependencies normalized from `workspace:`/`catalog:` ranges.
- Manifest/exports intact: `type: module`, `types: dist/index.d.ts`, root export map (`types` + `default` → `dist/index.js`), `files: ["dist"]`, version `0.1.0`.
- ESM + declarations present in the tarball; secret scan found no credential material (only the intentional `FAKE_TOKEN_NOT_A_SECRET` documentation placeholder, same convention as `@anthonypena/git-core`'s README).

### 5.4 Final diff/status review (refreshed; mandatory stop)

- Final gate re-run on the finished state (after the handshake rework): `build`, `test` (7 files / 63 tests), `typecheck`, `lint`, `pretty` all exit 0; the cleanup suite additionally passed 10 consecutive dedicated runs (10/10, 6/6 tests each) proving the phase handshakes are stable; `openspec validate lot-2-git-isomorphic --strict` exit 0 ("valid"); `node scripts/smoke-node.mjs` exit 0.
- Fresh git facts: HEAD is `c0cc7694a29eb7345a97ceefea67f0c07bcfc1ca` "fix(git-core): retry sync after remote advance" (the coordinated git-core corrective commit); this apply created no commits. Registry verified via `npm view @anthonypena/git-core versions`: `0.0.0-stage`, `0.1.0`, `0.1.1` are published (latest `0.1.1`), published through the repo's CI "Auto publish" workflow (`.github/workflows/main.yml` runs `pnpm run publish-new-packages` with `NPM_PUBLISH_TOKEN`); this apply published nothing.
- Workspace status (fresh): this apply changed only the new `libs/git-isomorphic/` package plus `pnpm-lock.yaml` (additive only: new importer + `isomorphic-git@1.45.16` and its 10 transitive dependencies; zero package keys removed, no existing importer modified; `@anthonypena/git-core` tests still pass 73/73 and its OpenSpec 2.3.0 tooling is intact).
- Pre-existing work preserved untouched: the uncommitted git-core corrective archive state (archived change dir, deleted change dir, synced spec — all uncommitted working-tree changes that predate this apply), the untracked `libs/git-expo/` skeleton, and all pre-existing OpenSpec artifacts (proposal/spec/design/config unchanged; only `tasks.md` checkboxes and this evidence section were edited). Disclosed deviation: `.prettierignore` excludes `openspec/` so the pre-existing `openspec/config.yaml` stays byte-for-byte identical while the `pretty` gate passes; spec files are included in `typecheck` (stricter than the git-core mirror).
- Inku Kami untouched by this apply: every operation on `/home/anthony/Projet/inku-kami` was read-only. Its working tree shows concurrent modifications from a separate session (its own `lot-2-git-adapters-integration` change); none were made or reverted here.
- No commit, no push, no npm publication, no archive: the inspected tarball was deleted after recording its checksum; `node_modules/` and `dist/` remain gitignored.
- **Stopped here for separate approval.** Remaining gates needing explicit approval: (1) publishing `@anthonypena/git-isomorphic@0.1.0` to npm, (2) letting `@anthonypena/git-expo` consume and validate against the local package, (3) the later Inku Kami integration change, and (4) reviewing/verifying/archiving this change.

### CI publication `ba58bf9` — correction validée localement (2026-12-27)

- Le commit `ba58bf9` (`feat(git): add isomorphic and Expo adapters`) a été poussé sur `js-libs/main` ; la run CI `52111405718`, job `161135042643`, a échoué à l’étape `Run tests`. Les étapes pretty/lint/publication ont été ignorées : cette run n’a publié ni `git-isomorphic` ni `git-expo`.
- Le journal complet montre **63/63 tests git-isomorphic réussis**. L’échec vient de `git-expo` : **72/72 tests réussis mais une erreur non gérée `write EPIPE`** à `src/integration/smart-http-fixture.ts:452` (`child.stdin.end(requestBody)`), pendant le test de rebase divergent. Vitest termine donc avec `Errors 1 error` et exit 1.
- Des checkouts propres du commit exact ont passé sous Node `20.20.2` / pnpm `12.21.0`, avec `HOME` vide, Debian 12 / Git `2.39.5`, Ubuntu 26.04 / Git `2.53.0`, puis la configuration du runner Ubuntu 26.04 / Git `2.56.1`. L’`EPIPE` est donc une course asynchrone intermittente à la fermeture du stdin CGI, pas une incompatibilité Node/Git déterministe.
- Les tasks **4.1, 5.1 et 5.4 avaient été rouvertes**. Le correctif ajoute un listener `child.stdin` dans les deux fixtures : `EPIPE` est consommé pendant que le handler `close` du CGI conserve la propriété de la réponse ; toute autre erreur stdin produit une 500 contrôlée, sans double réponse. Le nouveau `src/integration/stdin.spec.ts` couvre ces deux branches. Aucune spec ni API publique ne change.
- **Preuve de régression :** sans le listener, les 2 nouveaux tests échouent dans chacun des packages (`500` au lieu de `200` pour `EPIPE`, réponse non contrôlée pour `EINVAL`) ; avec le correctif, ils passent 2/2 dans chaque package.
- **Gate local complet :** build, typecheck, lint, prettier et OpenSpec strict exit 0 ; **8 fichiers / 65 tests** pour git-isomorphic (52 mockés + 13 intégration), **8 fichiers / 74 tests** pour git-expo.
- **Configuration exacte du runner :** Ubuntu 26.04, Git `2.56.1`, Node `20.20.2`, pnpm `12.21.0` ; install/build/test/pretty/lint du workspace exit 0, puis **10 runs consécutifs de chaque package exit 0** (65/65 et 74/74 à chaque run), sans erreur non gérée.
- **Tarballs :** git-isomorphic reste byte-identique à l’artefact validé, SHA-256 `38d9fc871eb0e28d3fd76aee70c7dd8529da7bbb82da73c72d7fc742f131adf8`. Pour git-expo, tous les fichiers hors `package.json` sont byte-identiques à l’artefact validé `5a5db940…` ; seul le toggle temporaire `private: false` → `true` diffère. Les fixtures et leurs tests ne sont pas publiés.
- **Revue finale 5.4 :** le correctif est limité à six fichiers (deux fixtures, deux `stdin.spec.ts`, deux `tasks.md`) ; `git diff --check` est propre et les copies isomorphic/expo sont identiques. La revue statique indépendante ne rapporte **aucun constat code** (double réponse, masquage d’échec, cleanup, API et scope examinés) ; elle n’a pas relancé les gates, dont les résultats ci-dessus ont été produits par l’agent principal. Les changements OpenSpec `git-core` préexistants et tout l’état Inku Kami sont préservés et **exclus** du futur commit. Aucun nouveau commit, push ou publication : arrêt pour autorisation explicite.

### Post-gate publication record (2026-12-27)

- Commit `6001043` (`fix(git): handle CGI stdin errors in fixtures`), limited to the six approved files, was pushed on `main`. CI run `52136975797` completed **success**, including tests/pretty/lint/publication. The EPIPE correction touched test fixtures only; published dist inputs remained unchanged.
- `@anthonypena/git-isomorphic@0.1.0` was published through npm Trusted Publishing and tag `releases/@anthonypena/git-isomorphic/0.1.0` was pushed. After the normal asynchronous metadata/tarball propagation, the downloaded registry tarball was **byte-identical** to the validated local artifact, SHA-256 `38d9fc871eb0e28d3fd76aee70c7dd8529da7bbb82da73c72d7fc742f131adf8`; registry metadata SHA-1/SHA-512 also matched.
- Commit `48d9213` (`chore(git-expo): enable package publication`) subsequently changed only Expo's `private` flag. CI run `52138298444` completed **success** and published `@anthonypena/git-expo@0.1.0`; its registry tarball is byte-identical to the validated artifact, SHA-256 `5a5db94002883212ae2745fa2e0aaa6cd0636a5306c129afb5c7438bc4139743`. Isomorphic was not republished because its release tag already existed.
- These publication events occurred **after** the earlier local-gate statements saying « no commit/publication »; those statements remain historical evidence for their own gate and are not rewritten. This section records the latest state. No commit after `48d9213` has been created; this evidence edit itself is uncommitted.

## 6. Verification corrective round (post-publication review)

- [x] 6.1 Make HTTP 401/403 take precedence over conflict wording, narrow the `dir`/`gitdir` requirement to repository-local operations, and add regression coverage for both auth statuses and the HTTP-only exemption.
- [x] 6.2 Add operation-scoped filesystem/HTTP diagnostic redaction, including bounded HTTP response previews, with isolated-client and credential-redaction tests; rebuild Isomorphic before consuming it from Expo.
- [x] 6.3 Cover asynchronous stdin failure injection during `end()` and make integration teardown tolerant of startup failure in both adapter packages.
- [x] 6.4 Wire the existing plain-Node smoke into `test:node` (build plus `node scripts/smoke-node.mjs`) and the default `test`; repeat all five stdin regression tests 10 times within Vitest using `test.each` or `describe.each` (50 tests, no shell loop); update README/evidence, re-run the complete corrective gate (build, tests, typecheck, lint, prettier, strict OpenSpec and package inspection), record exact counts/artifacts, and stop before any new version, commit, push, publication or archive approval.

- [x] 6.5 Align diagnostic secret expansion with `fix-git-diagnostic-redaction`: re-export `expandDiagnosticSecrets` from `@anthonypena/git-core`, remove the duplicated local implementation, keep `DiagnosticHeadRedactor` local, pass raw secrets to `emitDiagnostic` in port/HTTP diagnostics while expanding only for the streaming redactor, update focused tests/smoke, rebuild core → Isomorphic → Expo, re-run the complete package gates and record exact evidence before Inku Kami task 6.2; keep versions unchanged and stop before any commit, push, publication, sync or archive approval.

### Corrective-round evidence

- The review reproduced conflict kind on HTTP 401/403 and a fake token in a filesystem diagnostic before the fixes. The new auth-precedence, scoped-redaction, URI/filesystem and asynchronous-stdin tests are regression coverage for those findings.
- Operation-scoped clients are created per credential-bearing call; no global mutable secret or application credential store was added. Custom clients without the optional seam retain their existing diagnostics contract.
- **Task 6.4 permanent gate :** `pnpm test` passe avec **9 fichiers / 124 tests Vitest**, dont **50 tests stdin** (`5 cas × 10 répétitions` via `describe.each`, fixtures et cleanup isolés), puis enchaîne `test:node` : build tsup et `node scripts/smoke-node.mjs` exit 0 (`root exports, declarations, plain-Node fake-client composition, no forbidden imports`). `typecheck`, `lint`, `pretty` et la validation OpenSpec stricte passent également.
- **Inspection du package 6.4 :** `pnpm pack --pack-destination /tmp/iso-permanent-pack` produit `anthonypena-git-isomorphic-0.1.0.tgz`, SHA-256 `7b7140660bfc040604cc7510815302734f976bec250dc77182f4e5239e62d650`. L’archive contient uniquement `LICENSE`, `README.md`, `package.json` et les trois artefacts `dist/index.{js,js.map,d.ts}` ; aucun test, fixture, script ou OpenSpec. Le manifeste packé normalise `@anthonypena/git-core` en `0.1.1`. Le seul marqueur de credential trouvé est la fixture documentaire explicite `FAKE_TOKEN_NOT_A_SECRET`, sans vrai secret.
- **Scope 6.4 :** versions inchangées (core `0.1.1`, isomorphic/Expo `0.1.0`), aucun diff `pnpm-lock.yaml`, `git diff --check -- libs/git-isomorphic` propre. Les changements préexistants core/Expo/Inku Kami sont préservés. Aucun commit, push, publish, sync ou archive effectué ; arrêt pour autorisation explicite.

- **Task 6.5 core-helper alignment :** the package root now re-exports `expandDiagnosticSecrets` directly from `@anthonypena/git-core`; the local module exports only `DiagnosticHeadRedactor`. Port and HTTP `emitDiagnostic` calls receive raw secrets, while HTTP expands them only for the streaming redactor. The focused run passes **3 files / 50 tests**, including public identity with the core function, and the built Node smoke proves the same re-export and declarations.
- **Task 6.5 coordinated gates :** core passes **6 files / 89 tests** plus its Node smoke (30 differential cases and 12 648 combinations); Isomorphic passes **9 files / 125 tests** including 50 stdin repetitions plus its Node smoke; Expo passes **8 files / 146 tests** including 50 stdin repetitions plus its Node smoke against the rebuilt Isomorphic. Typecheck, lint, Prettier and strict OpenSpec validation exit 0 for all three packages.
- **Task 6.5 exact local artifacts :** core `0.1.1` SHA-256 `4a088dadf69016a4a09e61ca2fd7775dd63d4f659acd24f6ce99a50320fc0885`; Isomorphic `0.1.0` SHA-256 `c4bd63b504a5916077f76983f384c0736645cacf47c105486677e23a04516200`; Expo `0.1.0` SHA-256 `b888d9c96d9d8be0fc029feca7af6a6eaeba7be502a8a016a653528e025fd053`. Packed dist/README are byte-identical to the tested local artifacts and contain no tests, fixtures, scripts or OpenSpec files. Expo's bytes are unchanged because its own dist did not change, but its full gate was rerun against the new core/Isomorphic builds. Only the intentional `FAKE_TOKEN_NOT_A_SECRET` documentation fixtures were found.
- **Task 6.5 scope :** versions and `pnpm-lock.yaml` are unchanged, `git diff --check` is clean, and no commit, push, publication, sync or archive was performed. Earlier registry artifacts and APK/smoke evidence remain historical for the coordinated corrective runtime.

- **Coordinated release preparation (2026-12-28, local only) :** explicitly authorized under Inku Kami task 6.3, the package version is now **0.1.1** with normalized core dependency **0.1.2**; README status matches. Fresh gates pass **9 files / 125 tests** plus Node smoke, typecheck, lint, Prettier and strict OpenSpec validation. Pack `anthonypena-git-isomorphic-0.1.1.tgz` SHA-256 `53138d9064a85ff03e3a40bf17ebb40c4198768595bb2e82a9a86d4a44cb2976`; packed dist/README match the tested artifacts. `pnpm-lock.yaml` remains unchanged. Logs/evidence: `/tmp/release-prep-iso-{test,typecheck,lint,pretty}.log` and `/tmp/inku-release-prep-pack-evidence.txt`. The earlier `0.1.0` pack `c4bd63b5…` is historical. No commit, push, publication, registry pin, sync or archive was performed.

## Coordinated release publication (2026-12-30)

- The preceding “local only” preparation entry is retained as historical evidence for that gate. Separate explicit approval subsequently authorized the coordinated core → Isomorphic → Expo publication sequence.
- Commit `1ed119c641025903bb4acd5a2f4c31dd9c943728` (19 approved files) was pushed to `main`. CI run `52691840906` succeeded for every job and step, including build, tests, Prettier, lint and publish. Tag `releases/@anthonypena/git-isomorphic/0.1.1` points to that commit and npm `@anthonypena/git-isomorphic@0.1.1` is available.
- Registry tarball SHA-256 `53138d9064a85ff03e3a40bf17ebb40c4198768595bb2e82a9a86d4a44cb2976` is byte-identical to the validated local pack. Extracted `dist`, `README.md` and `package.json` are identical; npm SHA-512 integrity and SHA-1 shasum match. The packed manifest normalizes `@anthonypena/git-core` to `0.1.2`.
- Core `0.1.2` was published and verified first; Expo `0.1.1` was published only after this Isomorphic artifact passed its registry identity checks. The final publisher dry run reports `New package versions: []`. Full evidence: `/tmp/js-libs-release-execution-report.md`.
- No Inku Kami registry pin, clean `npm ci`, corrective APK/device run, sync/archive or `PLAN.md` update was performed. Inku Kami task 6.3 remains open. This evidence edit is uncommitted and grants no further authorization.

## Workflow follow-up

- Local preparation and the separately approved commit/push/publication of `@anthonypena/git-isomorphic@0.1.1` are complete; see the publication evidence above.
- Inku Kami must still consume the exact registry artifacts through a separately authorized clean `npm ci`, artifact identity checks and the full application gate before task 6.3 can be checked.
- Require the corrective APK build and manual clone/synchronization/refresh result on device before final review.
- Review, verify, sync and archive this change only after all consumer evidence is complete and separate explicit approvals have been obtained.
