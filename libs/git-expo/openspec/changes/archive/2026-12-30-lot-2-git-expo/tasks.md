# Tasks

## 1. Package scaffold

- [x] 1.1 Create the `@anthonypena/git-expo@0.1.0` manifest with root/`fs`/`git` exports, local scripts, limited runtime dependencies, explicit `isomorphic-git` HTTP default dependency and Expo SDK 58 peer/dev alignment; verify `pnpm install` succeeds without duplicating the app's Expo package.
- [x] 1.2 Add strict TypeScript, multi-entry tsup, Vitest, ESLint and Prettier configuration plus the three public entry points; verify typecheck and build emit the expected ESM files and declarations.
- [x] 1.3 Create the README skeleton with experimental `0.1.0` status, npm/local installation, entry-point map, limits, validation commands and local OpenSpec location; verify required headings and scripts match the manifest.

## 2. Pure helpers and path factory

- [x] 2.1 Implement root-pure URI decoding, parent directory, filesystem-error and stats helpers; verify plain-Node tests cover double encoding, invalid escapes, existing file URIs, `ENOENT` variants, unrelated errors, modes, sizes and timestamps without Expo mocks.
- [x] 2.2 Implement the pure path factory with caller-supplied document/repo identity and generated Git/worktree paths; verify ported tests cover custom names, relative/absolute resolution, trailing `/.`, encoded-prefix mapping, segment encoding and undefined/empty `documentDirectory` without module resets.
- [x] 2.3 Document the pure helpers and path factory with runnable Node examples; verify the examples execute from the root entry point and contain no static Expo import or hardcoded application name.

## 3. Expo filesystem client

- [x] 3.1 Implement the injectable `/fs` client for read/write/mkdir/readdir/rename/rmdir/unlink with explicit `Buffer`; verify fake-LegacyFS tests cover UTF-8/base64 round trips, parent creation order, existing parents, rename and idempotent deletion.
- [x] 3.2 Complete stat/lstat, unsupported links, invalid argument probes and structured diagnostics; verify tests cover stats/ENOENT mapping, silent expected probes, unexpected-failure entries, credential redaction and structural compatibility with `git-isomorphic` without `as never`.
- [x] 3.3 Document `/fs` construction, operations, diagnostics and limits with an injected-fake example; verify the example runs and source contains no application logger or Expo singleton.

## 4. Composed Expo Git port

- [x] 4.1 Implement the `/git` factory with required application identity and optional LegacyFS/HTTP/observer defaults confined to that subpath; verify tests cover custom composition, documented defaults and absence of exported singletons.
- [x] 4.2 Implement sandbox reset and worktree read/write/make-directory operations; verify tests cover exact reset ordering, repeated reset, nullable reads, direct UTF-8 overwrite without implicit parents and recursive directory creation.
- [x] 4.3 Implement delegation of every core primitive plus `listWorkFiles()` and `logPath()` through the internal structural-port seam; verify results/errors and configuration pass through unchanged and an app-style extended port is satisfied without importing its class.
- [x] 4.4 Add end-to-end composition tests with the real local Smart HTTP fixture and a Node-backed LegacyFS fake; verify clone/sync, divergent retry/conflict behavior and repository integrity, and complete README composition examples, prerequisites and the explicit on-device gate.

## 5. Integrated package gate and publication stop

- [x] 5.1 Run the full package gate (`build`, `test`, `lint`, `pretty`, `typecheck`) and strict OpenSpec validation; verify every command exits 0 and record actual pure/filesystem/composition/integration test counts under “Validation evidence”.
- [x] 5.2 Import the built pure root under plain Node without Expo mocks and inspect all built subpaths; verify exports/declarations, root Expo freedom and absence of Angular, SecureStore, application logger or PAL imports.
- [x] 5.3 Create and inspect the `0.1.0` tarball with `pnpm pack`; verify normalized internal versions, Expo peer range, entry-point files, absence of tests/fixtures/real secrets, and record the checksum under “Validation evidence”.
- [x] 5.4 Review the complete diff/status and record final evidence; verify only intended `git-expo` and workspace metadata files changed, Inku Kami is untouched, no commit/publication/native build occurred, and stop for separate approval.

## Validation evidence

> **Consumer-driven reconciliation — synchronous/asynchronous factory overloads.** A coordinated-consumer design issue required a backward-compatible reconciliation before Inku Kami integration: the integration design needs a **synchronous per-mount `useValue`** inside `mountOptions()`, with LegacyFS already statically imported by the consumer. `createExpoFsClient` and `createExpoGitPort` were previously always `async` solely because they lazily imported Expo when `legacyFs` was omitted. Both now use **TypeScript overload signatures over a shared synchronous builder**: supplying a **required** `legacyFs` returns a direct `ExpoFsClient`/`ExpoGitPort` (no `Promise`); omitting it retains the lazy-import `Promise` behavior (`defaults.loadLegacyFs` stays async). `await` accepts a direct value, so all existing `await` callers keep working; no static Expo import was added and the pure root is unchanged. The capability specs do not mandate async and were not weakened. Tasks **3.1–3.3, 4.1 and 5.1–5.4 were reopened** for re-verification against this change; focused compile-time + runtime overload tests were added (see design.md decision 6). A minimal `@internal defaults.loadLegacyFs` test seam was added to `/fs` (mirroring `/git`) so the omitted-path lazy default is deterministically testable under bare Node.

> **Documentation-precision pass (no runtime change).** Two review precisions were applied to documentation only (JSDoc, README Public API, design.md decision 6); runtime behavior is unchanged. (1) Documented the inherent **static-versus-runtime overload corner**: the returned type follows the *static* options type while dispatch checks `legacyFs` at *runtime*, so a wide-typed `ExpoFsClientOptions`/`ExpoGitPortOptions` variable containing `legacyFs` may be typed as `Promise` yet return a direct value — `.then()` on such a wide-typed call is unsafe; consumers should use object literals or the exported `...OptionsWithLegacyFs` annotations for synchronous calls, or simply `await` (safe for both branches). (2) Stopped conflating the built-in default loader with the optional `@internal` override: the Expo default LegacyFS loader is the internal `defaultLegacyFsLoader`, overridable through the `@internal defaults.loadLegacyFs` test seam (likewise `/fs`). Tasks **3.3 and 5.1–5.4 were reopened** for re-verification (JSDoc/declarations and README affect packed output); no implementation task was reopened because runtime is unchanged.

Recorded during apply (local phase only; no publication, no commit, no native build). All gate/pack/inspection results below were re-run fresh under the final standalone registry `~58.0.16` devDependency (the earlier `link:` approach was rejected and fully replaced).

> **Lockfile note — `sax` correction explicitly accepted by user.** The devDependency is the standalone registry range `"expo-file-system": "~58.0.16"` (peer range `^58.0.0` unchanged), installed with the workspace's normal `autoInstallPeers=true` (no global config change, no `link:`). The install edits exactly one pre-existing lockfile entry, which the user explicitly reviewed and accepted: the `sax@1.4.1` snapshot loses its `optional: true` flag (`optional: true` → `{}`) because the additive Expo/React-Native peer tree adds `xml2js@0.6.0`, which depends on `sax` non-optionally (the baseline had only the optional `needle@3.3.1` dependent). **User acceptance recorded:** the `sax@1.4.1` metadata correction (`optional: true` → `{}`) is approved with no version drift. Verified against the pre-git-expo backup (`/tmp/pnpm-lock.backup.yaml`): diff = **2 removed/changed original lines** (exactly the accepted `sax` correction) + **3162 additive lines** (git-expo importer + Expo peer tree); no other pre-existing entry is modified and there is no version drift. `pnpm install --frozen-lockfile` re-run and passes (exit 0). Resolved `expo-file-system` is `58.0.18` (satisfies `~58.0.16`; latest SDK-58 patch).

### Package gate (task 5.1) — all exit 0 (re-run fresh after the documentation-precision pass; doc-only, runtime unchanged)

Run from `libs/git-expo` via `pnpm run <script>` (frozen install run from `js-libs` root):

- `pnpm install --frozen-lockfile` (js-libs root): exit 0 — lockfile consistent.
- `build` (tsup, 3 entries): exit 0 → `dist/index.js`, `dist/fs.js`, `dist/git.js` + `.d.ts` + 2 shared chunks (rebuilt after the prettier fix so `dist/` matches final source).
- `typecheck` (`tsc --noEmit`): exit 0 (re-confirmed after the prettier fix).
- `lint` (eslint): exit 0.
- `pretty` (prettier --check): exit 0 (after `pretty-fix` reformatted `git.ts`/`git.spec.ts`).
- `test` (vitest run): exit 0 — **72 tests, 7 files** (64 pre-existing + 8 new overload-contract tests).
- `test:integration` (vitest run src/integration): exit 0 — **6 tests, 2 files** (subset of the 72; these now build the port through the **synchronous** overload because `makeExpoRepo` injects `legacyFs`).
- `pnpm exec openspec validate lot-2-git-expo --strict`: exit 0 — "Change 'lot-2-git-expo' is valid".

The documentation-precision pass changed only JSDoc comments, README and design.md (no runtime code); the full gate was re-run and stayed green (build/typecheck/lint/pretty exit 0, **72/72 tests**, strict OpenSpec valid), and a bare-Node built-artifact check confirmed the sync/async overload runtime behavior is byte-for-byte intact (sync returns direct values, omitted returns Promises, distinct ports).

### Test counts (task 5.1)

- Pure root helpers + path factory: **23** (`paths.spec.ts` 16 + `fs-helpers.spec.ts` 7).
- Filesystem (`/fs` client, fake LegacyFS): **21** (`fs.spec.ts` 17 pre-existing + 4 new overload-contract).
- Composition (`/git` port, structural-port seam): **18** (`git.spec.ts` 14 pre-existing + 4 new overload-contract).
- README runnable examples: **4** (`readme-examples.spec.ts`).
- Integration (real local Smart HTTP fixture + Node-backed LegacyFS fake): **6** (`integration/roundtrip.spec.ts` 3 + `integration/divergent.spec.ts` 3).
- Total: **72** across **7** files, all passing.

The 8 new overload-contract tests (compile-time + runtime) prove: the injected-LegacyFS call returns a direct `ExpoFsClient`/`ExpoGitPort` (assignable to the direct type at compile time; `not.toBeInstanceOf(Promise)` at runtime); all methods are present and the fs/worktree methods work; two calls create distinct clients/ports; the omitted-LegacyFS path returns a `Promise` and lazily invokes the default loader only on invocation; and providing `legacyFs` never invokes the lazy loader.

### Built-entry inspection (task 5.2) — fresh

- Bare-Node `import()` of `dist/index.js`, `dist/fs.js`, `dist/git.js`: all three load with no Expo mock. Root exports `createPaths, decodeUriPath, parentDir, toFsError, toStats`; `/fs` exports `createExpoFsClient`; `/git` exports `composeExpoGitPort, createExpoGitPort`.
- Root Expo freedom: `dist/index.js` imports only its pure shared chunk (`chunk-IXX7EAO2.js`), which has **0** `expo-file-system` references and **0** imports of its own. Expo references appear only in the `/fs`/`/git` chunk graph (lazy `import('expo-file-system/legacy')` default).
- Forbidden-import scan across all `dist/` files and `src/` + `package.json`: **0** matches for `@angular`, `angular`, `SecureStore`, `expo-secure-store`, `ConnectionInfo`, `domain/logger`, and `PAL` (word-boundary). `logError` appears **once**, only inside a negative guard assertion in `readme-examples.spec.ts` (`expect(source).not.toMatch(/domain\/logger|logError|.../)`) — never as an import. `inku-kami` appears **0** times in implementation files or the manifest.
- Declarations present: `dist/index.d.ts`, `dist/fs.d.ts`, `dist/git.d.ts`; all `exports` map targets exist. The shipped declarations carry the overload signatures: `createExpoFsClient(options: ExpoFsClientOptionsWithLegacyFs): ExpoFsClient` / `(options: ExpoFsClientOptions): Promise<ExpoFsClient>` and `createExpoGitPort(options: ExpoGitPortOptionsWithLegacyFs): ExpoGitPort` / `(options: ExpoGitPortOptions): Promise<ExpoGitPort>`, and export the new `ExpoFsClientOptionsWithLegacyFs`/`ExpoGitPortOptionsWithLegacyFs`/`ExpoFsClientDefaults` types.
- Built-artifact overload runtime proof (bare Node against `dist/`): injected-LegacyFS `createExpoFsClient`/`createExpoGitPort` return direct objects (`instanceof Promise` = **false**) with working methods (fs read/write round trip, git `writeWorkFile`/`readWorkFile` round trip); the omitted-LegacyFS calls return `Promise` (`instanceof Promise` = **true**) and resolve to working clients/ports via the injected `defaults` seam; two sync calls create distinct ports. No static Expo import exists in `src/fs.ts`/`src/git.ts` (scan = **0**), and the pure root chunk is unchanged (`chunk-IXX7EAO2.js`, expo=0/react-native=0/imports=0).

### Tarball (task 5.3) — latest (post documentation-precision pass)

- `pnpm pack --pack-destination /tmp/git-expo-pack-doc` → `anthonypena-git-expo-0.1.0.tgz` (**24 032 bytes**).
- SHA-256: `5a5db94002883212ae2745fa2e0aaa6cd0636a5306c129afb5c7438bc4139743`.
- (Supersedes the post-overload tarball `419a6431…`/23 269 bytes; the size grew because the added JSDoc now ships in the `.d.ts` declarations and the README corner guidance is packed. The packed `README.md` carries the static-versus-runtime corner guidance and the shipped `.d.ts` carries the de-conflated default-loader docs.)
- Packed manifest (`package/package.json`) scans: `link:` = **0**, `inku-kami` = **0**, `../../../` = **0** — no consumer-specific path or link leaks into packed metadata.
- Packed manifest deps: internal runtime deps normalized (`@anthonypena/git-core` `0.1.1`, `@anthonypena/git-isomorphic` `0.1.0`); Expo **peer** range `expo-file-system` `^58.0.0`; Expo **dev**Dependency `~58.0.16` (standalone registry range); entry points `.`/`./fs`/`./git`/`./package.json` all present.
- Contents: only `dist/` (js + d.ts + maps), `LICENSE`, `package.json`, `README.md`. **0** test/fixture/spec files; **no** credential/secret material.

### Final review (task 5.4) — performed and recorded; stopped at the approval gate

- `git status` / `git diff` in `js-libs` (HEAD unchanged at `c0cc769`): this session's work is exactly **`libs/git-expo/`** (new untracked package) + **`pnpm-lock.yaml`** (modified). The lockfile diff against the pre-git-expo baseline is the accepted `sax` correction (2 lines) plus purely additive entries (3162 lines: git-expo importer + Expo peer tree).
- Pre-existing/prior-lot changes are preserved untouched and are **not** from this session: the `git-core` `fix-git-sync-push-retry` archive + `git-workflows` spec edit, the `libs/git-isomorphic/` package (lot-1), and the prior lot-1 lockfile entries (the baseline backup already differs from HEAD by those lot-1 additions).
- Inku Kami: **I made no changes to Inku Kami** — every write this session targeted `js-libs/libs/git-expo/` (and `/tmp` scratch); `js-libs` and `inku-kami` are sibling projects with separate toolchains (pnpm vs npm). For accuracy: the Inku Kami working tree currently contains the **user's own separate in-progress integration work** (a `lot-2-git-adapters-integration/` OpenSpec changeset created 2026-12-26, removal of the old `src/infrastructure/git/` files on 2026-12-27 ~13:04, and modified domain/workflow files) that I did not create, modify or delete. An earlier "Inku Kami untouched" note in this file was imprecise (a `2>/dev/null`-masked check) and is corrected here.
- No commit (HEAD unchanged at `c0cc769`), no push, no publication (`pnpm pack` produced a local tarball for inspection only), no native build, no Inku Kami integration started by me.
- `dist/` and `node_modules/` are covered by the root `.gitignore`; no stray files created.
- The documentation-precision pass (static-versus-runtime corner + default-loader/override de-conflation) is included in this review: it changed only JSDoc/README/design.md, added no dependencies (lockfile still shows only the accepted `sax` correction versus baseline), and the full gate + bare-Node inspection + `pnpm pack` were re-run, producing the latest tarball SHA-256 `5a5db94002883212ae2745fa2e0aaa6cd0636a5306c129afb5c7438bc4139743` recorded above.
- **Status: local package phase complete and evidenced. Stopped at the mandatory approval gate.** Publication, Inku Kami integration, on-device validation and archiving all require separate explicit approval (see "Workflow follow-up").

### CI publication `ba58bf9` — correction validée localement (2026-12-27)

- Le commit `ba58bf9` (`feat(git): add isomorphic and Expo adapters`) a été poussé sur `js-libs/main` ; la run CI `52111405718`, job `161135042643`, a échoué à l’étape `Run tests`. Les étapes pretty/lint/publication ont été ignorées : cette run n’a publié ni `git-isomorphic` ni `git-expo`.
- Le journal complet montre **72/72 tests git-expo réussis mais une erreur non gérée `write EPIPE`** à `src/integration/smart-http-fixture.ts:452` (`child.stdin.end(requestBody)`), pendant le test « divergent histories rebase cleanly through the composed port and the rebased head pushes ». Vitest termine avec `Errors 1 error` et exit 1 ; `git-isomorphic` affichait de son côté 63/63 tests réussis.
- Des checkouts propres du commit exact ont passé sous Node `20.20.2` / pnpm `12.21.0`, avec `HOME` vide, Debian 12 / Git `2.39.5`, Ubuntu 26.04 / Git `2.53.0`, puis la configuration du runner Ubuntu 26.04 / Git `2.56.1`. L’`EPIPE` est donc une course asynchrone intermittente à la fermeture du stdin CGI, pas une incompatibilité Node/Git déterministe.
- Les tasks **4.4, 5.1 et 5.4 avaient été rouvertes**. Le correctif ajoute un listener `child.stdin` dans les deux fixtures : `EPIPE` est consommé pendant que le handler `close` du CGI conserve la propriété de la réponse ; toute autre erreur stdin produit une 500 contrôlée, sans double réponse. Le nouveau `src/integration/stdin.spec.ts` couvre ces deux branches. Aucune spec ni API publique ne change.
- **Preuve de régression :** sans le listener, les 2 nouveaux tests échouent dans chacun des packages (`500` au lieu de `200` pour `EPIPE`, réponse non contrôlée pour `EINVAL`) ; avec le correctif, ils passent 2/2 dans chaque package.
- **Gate local complet :** build, typecheck, lint, prettier et OpenSpec strict exit 0 ; **8 fichiers / 74 tests** pour git-expo (66 tests purs/filesystem/composition/README + 8 intégration), **8 fichiers / 65 tests** pour git-isomorphic.
- **Configuration exacte du runner :** Ubuntu 26.04, Git `2.56.1`, Node `20.20.2`, pnpm `12.21.0` ; install/build/test/pretty/lint du workspace exit 0, puis **10 runs consécutifs de chaque package exit 0** (74/74 et 65/65 à chaque run), sans erreur non gérée.
- **Tarballs :** tous les fichiers git-expo hors `package.json` sont byte-identiques à l’artefact validé SHA-256 `5a5db94002883212ae2745fa2e0aaa6cd0636a5306c129afb5c7438bc4139743` ; seul le toggle temporaire `private: false` → `true` diffère (pack courant `683811ec…`). Git-isomorphic reste byte-identique à `38d9fc…`. Les fixtures et leurs tests ne sont pas publiés.
- **Revue finale 5.4 :** le correctif est limité à six fichiers (deux fixtures, deux `stdin.spec.ts`, deux `tasks.md`) ; `git diff --check` est propre et les copies isomorphic/expo sont identiques. La revue statique indépendante ne rapporte **aucun constat code** (double réponse, masquage d’échec, cleanup, API et scope examinés) ; elle n’a pas relancé les gates, dont les résultats ci-dessus ont été produits par l’agent principal. Les changements OpenSpec `git-core` préexistants et tout l’état Inku Kami sont préservés et **exclus** du futur commit. Aucun nouveau commit, push ou publication : arrêt pour autorisation explicite.

### Post-gate publication record (2026-12-27)

- Commit `6001043` (`fix(git): handle CGI stdin errors in fixtures`), limited to the six approved files, was pushed on `main`. CI run `52136975797` completed **success**, including tests/pretty/lint/publication. The EPIPE correction touched test fixtures only; published dist inputs remained unchanged. `@anthonypena/git-isomorphic@0.1.0` was published first and its registry tarball matched SHA-256 `38d9fc871eb0e28d3fd76aee70c7dd8529da7bbb82da73c72d7fc742f131adf8` byte-for-byte.
- Commit `48d9213` (`chore(git-expo): enable package publication`) then changed only `libs/git-expo/package.json` from `private: true` to `private: false`. CI run `52138298444` completed **success**, including tests/pretty/lint/publication. Tag `releases/@anthonypena/git-expo/0.1.0` was pushed and `@anthonypena/git-expo@0.1.0` became available through npm Trusted Publishing.
- After the normal asynchronous metadata/tarball propagation, the downloaded Expo registry tarball was **byte-identical** to the validated local artifact, SHA-256 `5a5db94002883212ae2745fa2e0aaa6cd0636a5306c129afb5c7438bc4139743`; registry metadata SHA-1/SHA-512 also matched. Both adapter versions now report `0.1.0` from the registry.
- These publication events occurred **after** the earlier local-gate statements saying « no commit/publication »; those statements remain historical evidence for their own gate and are not rewritten. This section records the latest state. No commit after `48d9213` has been created; this evidence edit itself is uncommitted.

## 6. Verification corrective round (post-publication review)

- [x] 6.1 Encode decoded URI suffix segments while preserving Expo's encoded prefix, use absolute `file:///…` paths for relative empty-directory fallbacks, and add space/`@`/`%`/Unicode/double-encoded regression tests.
- [x] 6.2 Normalize rejected LegacyFS missing-file errors, surface non-duplicate parent failures, preserve idempotent deletion and accept Node's string encoding form, with focused regression tests.
- [x] 6.3 Add operation-scoped filesystem/HTTP redaction and prove through the composed port that fake usernames/tokens do not appear in filesystem diagnostics or HTTP previews.
- [x] 6.4 Cover asynchronous stdin failure injection during `end()` and make integration teardown tolerant of startup failure in both adapter packages.
- [x] 6.5 Make wide factory options type-safe with explicit direct-value/`Promise` unions and compile-time regression tests, while preserving the synchronous injected-LegacyFS and asynchronous omitted-LegacyFS overloads.
- [x] 6.6 Add a permanent plain-Node smoke covering built root/subpath exports and declarations, URI fallbacks, synchronous/asynchronous factories, scoped filesystem behavior and the composed port; wire it into `test:node` (build plus `node scripts/smoke-node.mjs`) and the default `test`; repeat all five stdin regression tests 10 times within Vitest using `test.each` or `describe.each` (50 tests, no shell loop); reconcile README/evidence, re-run the complete corrective gate (build, tests, typecheck, lint, prettier, strict OpenSpec and package inspection), and stop before any new version, commit, push, publication or archive approval.

### Corrective-round evidence

- Before the fixes, reproductions showed a fake token in `git.fs` `Error.message`, an `EACCES` parent failure swallowed by `writeFile`, raw URI suffixes, and `file://notes/...` authority-shaped fallback URIs.
- The composed credential test initially ran against the previous Isomorphic `dist`; after rebuilding Isomorphic, it passed and proved that Expo consumes the new operation-scoped port rather than merely testing the helpers in isolation.
- **Task 6.6 permanent gate :** `pnpm test` passe avec **8 fichiers / 146 tests Vitest**, dont **50 tests stdin** (`5 cas × 10 répétitions` via `describe.each`, fixtures et cleanup isolés), puis enchaîne `test:node` : build tsup et `node scripts/smoke-node.mjs` exit 0. Le smoke importe les trois exports packagés, inspecte declarations et chunks partagés, vérifie le graphe pur du root, les fallbacks URI, les factories sync/async, la redaction filesystem scopée et le port composé avec LegacyFS/HTTP factices. `typecheck`, `lint`, `pretty` et OpenSpec strict passent.
- **Mutation 6.6 :** une altération temporaire du fallback URI dans le chunk buildé fait échouer le smoke avec exit 1 sur une assertion ; le backup est restauré et le smoke rejoué avec succès. Aucun source n’est modifié par cette preuve.
- **Inspection du package 6.6 :** `pnpm pack --pack-destination /tmp/expo-permanent-pack` produit `anthonypena-git-expo-0.1.0.tgz`, SHA-256 `b888d9c96d9d8be0fc029feca7af6a6eaeba7be502a8a016a653528e025fd053` (16 entrées). L’archive contient uniquement `LICENSE`, `README.md`, `package.json`, les entrées/chunks JS, maps et declarations `dist` ; aucun test, fixture, script ou OpenSpec, et aucun marqueur de credential détecté. Le manifeste packé normalise core `0.1.1`, isomorphic `0.1.0` et conserve le peer `expo-file-system: ^58.0.0`. Les `dist` et README packés sont byte-identiques aux artefacts locaux testés.
- **Scope 6.6 :** versions inchangées (core `0.1.1`, isomorphic/Expo `0.1.0`), aucun diff `pnpm-lock.yaml`, `git diff --check` propre sur core/isomorphic/Expo. Les suppressions/archive et specs préexistantes ainsi que tout l’état Inku Kami sont préservés. Aucun commit, push, publish, sync ou archive effectué ; arrêt pour autorisation explicite. The earlier static-versus-runtime overload corner is historical and is superseded by task 6.5's explicit wide-options union.

- **Coordinated release preparation (2026-12-28, local only) :** explicitly authorized under Inku Kami task 6.3, the package version is now **0.1.1** with normalized dependencies core **0.1.2** and Isomorphic **0.1.1**; README status matches and the peer range remains `expo-file-system: ^58.0.0`. Fresh gates pass **8 files / 146 tests** plus Node smoke, typecheck, lint, Prettier and strict OpenSpec validation. Pack `anthonypena-git-expo-0.1.1.tgz` SHA-256 `0f3b715502ad012e5c905b4cbe1c934879859fade71b220c44922f2e32846463`; packed dist/README match the tested artifacts. `pnpm-lock.yaml` remains unchanged. Logs/evidence: `/tmp/release-prep-expo-{test,typecheck,lint,pretty}.log` and `/tmp/inku-release-prep-pack-evidence.txt`. No commit, push, publication, registry pin, sync or archive was performed.

## Coordinated release publication (2026-12-30)

- The preceding “local only” preparation entry is retained as historical evidence for that gate. Separate explicit approval subsequently authorized the coordinated core → Isomorphic → Expo publication sequence.
- Commit `5d28ab8794bbcd1ef652a685271c709c5f9e45e9` (20 approved files) was pushed to `main`. CI run `52692337268` succeeded for every job and step, including build, tests, Prettier, lint and publish. Tag `releases/@anthonypena/git-expo/0.1.1` points to that commit and npm `@anthonypena/git-expo@0.1.1` is available.
- Registry tarball SHA-256 `0f3b715502ad012e5c905b4cbe1c934879859fade71b220c44922f2e32846463` is byte-identical to the validated local pack. Extracted `dist`, `README.md` and `package.json` are identical; npm SHA-512 integrity and SHA-1 shasum match. The packed manifest normalizes core to `0.1.2` and Isomorphic to `0.1.1`, and retains peer `expo-file-system: ^58.0.0`.
- Core `0.1.2` and Isomorphic `0.1.1` were published and verified first. Local `main` and `origin/main` now point to the Expo commit, and the final publisher dry run reports `New package versions: []`. Full evidence: `/tmp/js-libs-release-execution-report.md`.
- No Inku Kami registry pin, clean `npm ci`, registry consumer gate, corrective APK/device run, sync/archive or `PLAN.md` update was performed. Inku Kami tasks 6.3–6.5 remain open. This evidence edit is uncommitted and grants no further authorization.

## Workflow follow-up

- Local preparation and the separately approved commit/push/publication of `@anthonypena/git-expo@0.1.1` are complete; see the publication evidence above.
- Validate all three exact registry artifacts together in Inku Kami through a separately authorized clean `npm ci`, artifact identity checks and the full application gate before checking task 6.3 or pinning any further version.
- Require the corrective APK build and manual clone/synchronization/conflict-free-refresh result on device before final review, old-adapter deletion or archive.
- Review, verify, sync and archive the lot-2 integration only after all registry and native evidence is complete and separate explicit approvals have been obtained.
