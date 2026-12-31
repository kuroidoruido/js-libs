# Verification Evidence

## Initial implementation gates (superseded)

These results predate the marker-collision correction and are retained only as history:

- `pnpm run test` — **6 test files passed, 85/85 tests passed**. Log: `/tmp/git-core-redaction-test.log`.
- `pnpm run typecheck` — `tsc --noEmit` passed. Log: `/tmp/git-core-redaction-typecheck.log`.
- `pnpm run lint` — ESLint passed for `src`. Log: `/tmp/git-core-redaction-lint.log`.
- `pnpm run pretty` — Prettier check passed. The initial check flagged four changed files; only those files were formatted before the successful final run. Log: `/tmp/git-core-redaction-pretty.log`.
- `pnpm run build` — ESM and declaration builds passed. Log: `/tmp/git-core-redaction-build.log`.
- Built-package smoke through the `@anthonypena/git-core` self-reference — **11 expanded credential forms redacted**, with `repoUsername` and URL credentials protected. Log: `/tmp/git-core-redaction-built-smoke.log`.

Focused verification during implementation:

- Task 1.1: helper tests **4/4** and typecheck passed.
- Task 1.2: helper + contracts tests **14/14** and typecheck passed.
- Task 1.3: build passed and the documented package import returned `true` for both documented forms.
- Task 2.1: clone tests **14/14** passed.
- Task 2.2: sync tests **22/22** passed.
- Task 2.3: commit tests **18/18** passed.
- Task 2.4: clone + commit + sync example/workflow suites **54/54** passed.

## Historical corrected-package gates (before permanent Node wiring)

Run from `js-libs/libs/git-core` after the earliest/longest and empty-fallback correction:

- `pnpm run test` — **6 test files passed, 89/89 tests passed**. Log: `/tmp/git-core-redaction-final-test.log`.
- `pnpm run typecheck` — `tsc --noEmit` passed. Log: `/tmp/git-core-redaction-final-typecheck.log`.
- `pnpm run lint` — ESLint passed for `src`. Log: `/tmp/git-core-redaction-final-lint.log`.
- `pnpm run pretty` — Prettier check passed. Log: `/tmp/git-core-redaction-final-pretty.log`.
- `pnpm run build` — ESM and declaration builds passed. Log: `/tmp/git-core-redaction-final-build.log`.
- Built-package clone smoke through the `@anthonypena/git-core` self-reference — safe markers preserved; `red`/`acted`, `]X` recombination, single-character and circular-marker collisions contained; raw port inputs and outcomes unchanged. Log: `/tmp/git-core-redaction-final-built-smoke.log`.
- Final differential smoke against Node `Buffer` — **30 deterministic UTF-8/URI/redaction inputs passed**. Log: `/tmp/git-core-redaction-final-differential.log`.

Corrective regression proof:

- The three new contracts regressions failed on the sequential implementation (**3 failed, 10 passed**) before the correction: `red`/`acted`, single-character/circular marker, and marker recombination. The recombination fixture was corrected from `dX` to `]X` and also failed before the fix.
- Final focused helper + contracts tests: **17/17 passed** with typecheck.
- Final focused clone + sync + commit tests and README examples: **55/55 passed**.

## Historical final validation and independent review

- `openspec validate fix-git-diagnostic-redaction --strict` — valid. Log: `/tmp/git-core-redaction-final-openspec-strict.log`.
- Post-evidence Prettier check and `git diff --check` — passed. Log: `/tmp/git-core-redaction-final-pretty-after-evidence.log`.
- Post-review confirmation gates on unchanged production sources — **6 files, 89/89 tests**, typecheck, lint, Prettier, and ESM+DTS build all passed. Logs: `/tmp/git-core-redaction-confirm-{test,typecheck,lint,pretty,build}.log`.
- Scope inspection — `package.json` remains version `0.1.1`, package/lockfile diffs are empty, and the pre-existing deleted/active archive plus modified main spec statuses are unchanged. No common real-secret patterns were found; added URL fixtures use `example.invalid`.
- Independent re-review by `core-redaction-review` — **no in-scope findings; the earlier HIGH marker-splice leak is fixed**. Targeted adversarial cases and 3000 deterministic fuzz iterations passed.
- Additional built-package exhaustive smoke — **12,648 deterministic secret/text combinations passed** with no listed form in affected values. Log: `/tmp/git-core-redaction-final-exhaustive.log`.

Accepted low residual risks from the independent review: empty fallback removes the redaction-marker signal for affected values; pathological very large payloads can increase fallback cost; CESU-8/WTF-8 percent forms of lone surrogates are not among the explicitly listed representations.

## 3.1 Permanent Node smoke (current)

- Added `scripts/smoke-node.mjs`, using only plain Node assertions against the built ESM. It covers built exports/declarations and runtime imports, direct and composed workflows (sync, pull/push, commit and scheduler), diagnostic redaction, built clone marker collisions including static-metadata drift, targeted recombination/single-character/circular cases, **30 differential UTF-8/URI cases**, and **12,648 deterministic secret/text combinations**.
- `package.json` now defines `test:node` as `pnpm run build && node scripts/smoke-node.mjs`; the default `test` runs Vitest and then `test:node`. Lint includes `scripts/*.mjs` and README documents the permanent gate.
- `pnpm run test:node` — build passed and the script reported exactly **30 differential cases** and **12,648 exhaustive combinations**. Log: `/tmp/git-core-permanent-test-node.log`.
- Redaction assertions recursively inspect `message`/`error`/`details` values only; static metadata and object keys are excluded. The review's low items were addressed with direct primitive/error/commit/scheduler behavior and the username `clone` static-scope drift case.
- Mutation proof — a deliberate generated-`dist` marker mutation was rejected, then the backup was restored and the reinforced gate passed again. Logs: `/tmp/git-core-permanent-mutation.log` and `/tmp/git-core-permanent-test.log`.

## 3.2 Permanent gate results (current)

- `pnpm run test` — **6 Vitest files, 89/89 tests passed**, followed by the permanent Node smoke with **30 + 12,648 checks**. Log: `/tmp/git-core-permanent-test.log`.
- `pnpm run typecheck` — passed. Log: `/tmp/git-core-permanent-typecheck.log`.
- `pnpm run lint` — passed for `src` and `scripts`, including the `.mjs` smoke. Log: `/tmp/git-core-permanent-lint.log`.
- `pnpm run pretty` — passed. Log: `/tmp/git-core-permanent-pretty.log`.
- `pnpm run build` — ESM and declarations passed. Log: `/tmp/git-core-permanent-build.log`.

## 3.3 Final scope validation (historical before coordinated version preparation)

- `openspec validate fix-git-diagnostic-redaction --strict` — valid. Log: `/tmp/git-core-permanent-openspec.log`.
- Final Prettier check and `git diff --check` — passed. Log: `/tmp/git-core-permanent-pretty-final.log`.
- Scope inspection — version was `0.1.1` at this gate, lockfile diff was empty, and this round's manifest edit was limited to `test`, `test:node` and lint scripts. Pre-existing archive/deletion/main-spec statuses are unchanged. No common real-secret patterns or absolute user paths were found in the permanent gate files.
- Independent permanent-gate review — no blocking findings. Its two low items (whole-entry assertions and partial Node behavior coverage) were addressed, followed by fresh gates and mutation verification.

## Coordinated corrective release preparation (2026-12-28)

- Local preparation only was explicitly authorized under Inku Kami task 6.3. The package version is now **0.1.2** and the README status matches. This authorization does not permit commits, push, publication, registry pinning, APK build, sync or archive.
- Fresh gates pass: **6 files / 89 tests**, permanent Node smoke with 30 differential cases and 12,648 combinations, typecheck, lint, Prettier and strict OpenSpec validation. Logs: `/tmp/release-prep-core-{test,typecheck,lint,pretty}.log`.
- `pnpm install --lockfile-only --offline` succeeds with **no lockfile diff**. Log: `/tmp/inku-release-prep-lockfile.log`.
- Local pack: `anthonypena-git-core-0.1.2.tgz`, SHA-256 `057f3994f80dc3f884c3fc623151f3e36e7425bbe8d822f256c6aa363b80f157`. Packed dist/README match the tested local artifacts and contain no tests, fixtures, scripts or OpenSpec files. Evidence: `/tmp/inku-release-prep-pack-evidence.txt`.
- The earlier `0.1.1` pack `4a088dad…` and all older registry/APK/smoke artifacts are historical for this candidate.

## Coordinated corrective release publication (2026-12-30)

The earlier “Local preparation only” paragraph above is retained as historical evidence for that gate. Separate explicit approval subsequently authorized exactly three sequential commit/push/publication stages; no other files or versions were included.

- **Core:** commit `c5398f3c62b7429bedd87748c3a6f0f6f0d30a2f` (20 approved files) was pushed to `main`. CI run `52691385982` succeeded for every job and step, including build, tests, Prettier, lint and publish. Tag `releases/@anthonypena/git-core/0.1.2` points to that commit and npm `@anthonypena/git-core@0.1.2` is available.
- **Core registry artifact:** SHA-256 `057f3994f80dc3f884c3fc623151f3e36e7425bbe8d822f256c6aa363b80f157`, byte-identical to the validated local pack. Extracted `dist`, `README.md` and `package.json` are identical; npm SHA-512 integrity and SHA-1 shasum match the downloaded bytes.
- **Coordinated order completed:** Isomorphic commit `1ed119c641025903bb4acd5a2f4c31dd9c943728` / CI `52691840906` / npm `0.1.1`, then Expo commit `5d28ab8794bbcd1ef652a685271c709c5f9e45e9` / CI `52692337268` / npm `0.1.1`. Their tags and registry artifacts were verified before the next stage and are recorded in `/tmp/js-libs-release-execution-report.md`.
- Final publisher dry run reports `New package versions: []`. Local `main` and `origin/main` both point to `5d28ab8794bbcd1ef652a685271c709c5f9e45e9`. At the publication stop boundary, only the 11 reviewed, pre-existing retry archive/spec exclusions remained uncommitted; this separate documentation edit is also uncommitted.
- **Stop boundary (historical):** at that stop, no Inku Kami manifest edit, clean registry `npm ci`, registry consumer gate, corrective APK/device run, sync/archive or `PLAN.md` update had been performed. The separately authorized clean registry gate (task 6.3), corrective APK/device gate with the explicit manual user result (task 6.4) and task 6.5 closure were subsequently completed and archived in Inku Kami; see “4.3 External status synchronization” below. The earlier open wording is retained only as history.

## 4.1 Corrective round — credential leak closure (current)

- Standard `application/x-www-form-urlencoded` serialization (the `URLSearchParams` form) and its lowercase-percent variant were added to `expandDiagnosticSecrets`; the legacy component forms are retained for backward compatibility. Mixed-percent-case and double-`encodeURI` forms remain excluded by contract.
- Free-text `scope` and `namespace` diagnostic values are now redacted; the fixed `level` enum and diagnostic schema keys remain excluded from matching.
- Focused gates after the artifacts: **5 files / 76 tests**, build plus standard-form probes (`a~b`, `a!b'c(d)e`, `a ~b`, `päss🔐`, `A\ud800B`) and metadata probes passed. Logs: `active-specs-verify/focused-corrective-vitest-after-artifacts.log` and `active-specs-verify/build-probes-corrective-4-1.log` in `/tmp/inku-apk6-backup.mQ8ply`.
- `openspec validate fix-git-diagnostic-redaction --strict` — valid. Log: `active-specs-verify/openspec-strict-corrective-4-1.log`.

## 4.2 Corrective round — permanent oracles and caller documentation (current)

- `scripts/smoke-node.mjs` now checks the standard form against an independent `URLSearchParams` oracle for all **30** differential cases (including lone surrogates, where `encodeURIComponent` throws but `URLSearchParams` applies USVString replacement), plus the lowercase standard variant.
- Targeted standard-form fixtures `a~b`, `a!b'c(d)e` and `a ~b` prove redaction where the standard serializer differs from `encodeURIComponent`; they are deliberately outside the historical **30** and **12,648** counters, which are unchanged.
- Exclusion boundaries are pinned: mixed percent-case variants and double-`encodeURI` forms (`/ü `, `/%` fixtures) are asserted NOT to match, so widening coverage requires a spec change. **(Extended in 4.6 and 4.9, see below: every excluded family is now pinned on every covered base, with per-fixture non-vacuity guards.)**
- Redaction assertions now inspect the free-text `scope` and `namespace` values in addition to `message`/`error`/`details`, while still excluding the fixed `level` enum and schema keys; the `clone`/`acted` metadata collision case asserts `scope === 'git.'` and `namespace === ''`.
- `CloneFailure.detail` JSDoc and the README now state that `CloneOutcome.detail` is raw and must be sanitized by callers with `expandDiagnosticSecrets` before logging or persisting.
- `pnpm run test` — **6 Vitest files / 93 tests passed**, then the permanent Node smoke with **30 + 12,648** checks, targeted fixtures and exclusion boundaries. `pnpm run typecheck`, `pnpm run lint` and `pnpm run pretty` all passed. Logs: `active-specs-verify/core-{test,typecheck,lint,pretty}-after-4-2.log` in `/tmp/inku-apk6-backup.mQ8ply`.

## 4.3 External status synchronization (current)

- The `git-workflows` delta was synchronized to `openspec/specs/git-workflows/spec.md`: only the `Credential confidentiality` requirement block was replaced, now with **7 scenarios** (adding free-text metadata collisions). A diff against the pre-corrective backup confirms no other line changed in this sync (`active-specs-verify/main-spec-sync-4-3.diff`); the other uncommitted differences against `HEAD` (port-boundary error mapping, push and sync behavior) predate this round and are preserved unchanged. `openspec validate fix-git-diagnostic-redaction --strict` and `openspec validate --specs` (**2 passed, 0 failed**) both pass. Logs: `active-specs-verify/openspec-strict-after-sync.log` and `active-specs-verify/openspec-validate-specs-after-sync.log`.
- External statuses marked done on archived evidence, not on new runs: Inku Kami task **6.3** clean registry gate, task **6.4** corrective APK/device gate (explicit manual user report « j'ai tout revalidé : clone, sync, commit, push, c'est ok ») and task **6.5** closure are complete, and the integration change is archived at `inku-kami/openspec/changes/archive/2026-12-30-lot-2-git-adapters-integration/` with **21/21 tasks** (evidence at lines 187, 197 and 213–218 of its `tasks.md`).
- This change's own sync/archive remains separate and is NOT performed here; no commit, push, publication, APK rebuild or `PLAN.md` edit was made. Because the runtime changed after the archived native evidence, the native gate must be re-evaluated before any future release.

## 4.4 Coordinated gates and first adversarial review (historical)

- Coordinated gates passed: core **6 files / 93 tests** + smoke, isomorphic **9 files / 125 tests**, Expo **8 files / 146 tests**, Inku Kami **368 tests**, typecheck, lint (351 files), strict Knip and coverage **93.73 % lines**. Logs: `active-specs-verify/{core,isomorphic,expo,inku}-*-4-4.log` in `/tmp/inku-apk6-backup.mQ8ply`.
- Independent adversarial review (`redaction-adversarial-review`, read-only child): **FAIL**, 2 blocking and 4 warnings. Vectors reproduced first-hand against the built package before fixing: lowercase `encodeURI` (`päss/word` → `p%c3%a4ss/word`), lowercase legacy (`~ü ` → `~%c3%bc+`), bigint detail bypass (`{count:12345n}` → `{"count":"12345"}`), and `WriteScheduler` emitting diagnostics without secrets. Report preserved in the session transcript.
- Tooling side effect found and cleaned: `pnpm exec` run inside Inku Kami created `pnpm-workspace.yaml` and `pnpm-lock.yaml` (birth timestamps 2026-12-30 17:34:32/37, during these gates). Both untracked files were removed to restore the initial repository state; Inku Kami lint returned to **351 files, exit 0**. No user file was touched.

## 4.5 Encoded-form coverage and bigint bypass closure (current)

- `expandDiagnosticSecrets` now also covers lowercase `encodeURI` and lowercase legacy (`%20` as `+`) forms. Focused Vitest: **2 files / 23 tests**. Probe against the built package: the 6 previously leaking combinations now report **0 leak**.
- `sanitize` stringifies bigint **through** `redact`, closing the bypass; plain numbers and booleans keep their type. Regression added in `contracts.spec.ts`.

## 4.6 Permanent gate hardening and mutation proofs (current)

- Fixed a pre-existing gate bug found by mutation testing: coverage assertions in `verifyDifferentialCases` sat **inside** the `try` that handles throwing encoders, so a missing form was swallowed by `catch`. Assertions now sit outside the `try`.
- No-leak assertions now use `allForms(secrets)` = union of the library expansion and independent `URLSearchParams`/`encodeURIComponent`/`encodeURI`/`Buffer` oracles, so a dropped form fails instead of disappearing from the reference set. Coverage assertions keep using library-only forms, and `verifyEncodedCredentialTexts` asserts both directions (oracle form must be covered, and must not appear in output).
- Added: encoded credential text sweep, raw `CloneOutcome.detail` contract case, non-string primitive case, bigint-aware value collection, and pinned exclusions with a non-vacuity guard.
- Mutation proofs against the built `dist` (each restored afterwards, final run green): removing lowercase URI, bigint redaction, standard form, or namespace redaction each made the smoke fail (**4/4 detected**). Logs: `active-specs-verify/mutation-*-4-6.log`.

## 4.7 Contract scope and synchronization (current)

- Delta and main spec synchronized: one modified requirement (`Credential confidentiality`) plus two added requirements (`Credential redaction scope`, `Credential redaction exclusions and raw details`). `commitChanges`/`WriteScheduler` are explicitly outside the redaction scope and documented as caller responsibilities; exclusions, bigint handling and raw `detail` are specified. Strict validation and `openspec validate --specs` (**2 passed, 0 failed**) pass without new warnings; an intermediate >500-character requirement text was split to avoid introducing a warning.

## 4.8 Counter-review round 2 and closure round 4.9 (current)

- Second independent adversarial review: **PASS on the enumerated contract**, with one high warning (W1) and one valid documentation finding (W2). Confirmed first-hand before fixing:
  - **W1 silent cells** (neither covered nor pinned): lowercase canonical (`ab%CDef` → `ab%cdef`), legacy URI (`a/b c` → `a/b+c`), lowercase legacy URI (`ü/x y` → `%c3%bc/x+y`), double standard form (`~` → `%257E`). All four leaked.
  - **W2 unsound caller demo**: the smoke demonstrated caller sanitization with sequential `split`/`join`, which leaves `https://[redacted]:[[redacted]acted]@…` with both `red` and `acted` visible.
- Closure approved by the user: cover + scope + pin, and export a safe helper.
- `expandDiagnosticSecrets` now also covers lowercase canonical, legacy URI with lowercase variant, and double standard form. **Correction in 4.10:** the initial claim that lowercasing a double-encoded form is a no-op was wrong for double standard forms containing `%2B` (secret with a space); the lowercase-double variant is covered since 4.10, and only inner-lowercase/mixed-case double variants remain pinned exclusions.
- New exported `redactDiagnosticText(text, secrets)` reuses the collision-safe algorithm; the smoke and README now use and recommend it, with the `red`/`acted` counterexample pinned in Vitest and in the Node smoke.
- `verifyExcludedForms` now derives candidates from **every** covered base (canonical, standard, component, URI, legacy) and pins mixed percent-case, partial single-digit case changes, inner-lowercase double forms, double `encodeURI`, hybrid serializations, unreserved-character encoding and Base64, with a **per-fixture** non-vacuity guard: **106 exclusion assertions** over 8 fixtures.
- Encoded sweep deduplicated to distinct oracle forms and extended with latin1 and the new vectors: **158 encoded credential texts**.
- Mutation proofs for the new forms: removing lowercase canonical, legacy URI, lowercase legacy URI or double standard form each made the smoke fail (**4/4 detected**), restoration green. Logs: `active-specs-verify/mutation-*-4-9.log`.
- Focused Vitest after closure: **2 files / 27 tests**; full core gate: **6 files / 99 tests** + smoke, typecheck, lint, Prettier all exit 0. Logs: `active-specs-verify/core-*-4-9.log`.
- Numeric details are recorded as an accepted residual limit with their concrete vector (`12345` against password `'12345'`), not as a non-vector; the smoke value collector intentionally inspects strings and bigint only, so the gate cannot fail without a possible library-side fix.

## 4.10 Closing counter-review round 3 (current)

- Third independent adversarial review: **FAIL on one residual blocking finding (N7)**, plus pin-coverage and documentation warnings (N1, N3) and composition-space scoping remarks (N2, N5). All round-2 closures (G, E, E2, F2, W2, W3) were verified fixed, and the 106/158 counters were replicated exactly.
- **N7 reproduced first-hand before fixing:** the lowercase-percent variant of the double standard form leaked for every secret containing a space (`a b` → `a%2bb`, `a/b c` → `a%252Fb%2bc`, `~ ` → `%257E%2b`), because the double form then contains `%2B`, a lettered triplet. The 4.9 “no-op” justification was therefore factually wrong for that base; it holds only when no lettered triplet survives outside `%25`.
- Fix: `add(lowercasePercents(doubleForm))` restored with a corrected comment; focused Vitest now covers `a%2Bb`/`a%2bb` and keeps inner-lowercase/mixed-case double variants as exclusions. Probe after fix: **0 leak** on the three N7 vectors. Mutation proof: removing that line makes the smoke fail, restoration green (`active-specs-verify/mutation-lowercase-double-standard-4-10.log`).
- **N1:** inner-lowercase pins now cover **both** double bases (standard and URI-component), not only the standard one.
- **N3:** HTML entity candidates (decimal and hexadecimal) added to the exclusion pins, so the README claim is now true.
- **N2/N5:** the requirement, scenario and README now scope the pin claim to “every excluded family **on the covered bases**”; cross-base double encodings, triple encodings and transformed latin1 remain excluded by clause without an exhaustive pin, because that composition space is unbounded. The added requirement text was trimmed to 495 characters to avoid introducing a >500-character validation warning.
- Gate counters after closure: **178 encoded credential texts**, **130 exclusion assertions** over 9 fixtures, each with a per-fixture non-vacuity guard. README counters and wording updated accordingly (including “bigint primitives” instead of the outdated “non-string primitives”).

## 4.11 Final review pass and gate hygiene (current)

- Fourth independent adversarial review: **PASS**. Every blocking from the four passes was reproduced then verified closed; the matrix of cells required by the requirement text (enumerated bases × identity/lowercase-percent, plus latin1) over 17 probes reports **0 violation**, the 130/178 counters were replicated exactly, and a 3,000-iteration fuzz over the union of forms reports 0 leak.
- Three INFO refinements remained and are now applied:
  - **F1:** 14 of the 130 exclusion assertions were vacuous because HTML entity candidates are empty on ASCII-only fixtures. Empty candidates are now skipped, leaving **116 exclusion assertions**, with per-fixture non-vacuity guards still green and the real HTML pins preserved on non-ASCII fixtures.
  - **F2:** “mixed-case double forms” wording was imprecise because those variants coincide with the covered lowercase-double form. Requirement, scenario, README and design now state “inner-lowercase double forms (mixed-case double variants coincide with the covered lowercase-double form)”.
  - **F3:** counters are assertions, not distinct cells; README wording already says assertions.
- Final core gate after these edits: **6 files / 99 tests** + smoke (30 differential, 12,648 exhaustive, 178 encoded texts, 116 exclusion assertions), typecheck, lint, Prettier, strict OpenSpec and specs validation all exit 0. Coordinated isomorphic/Expo/Inku Kami gates re-run green (125 / 146 / 368 tests, typecheck, lint, strict Knip, OpenSpec 15/15).

## 4.12 Closure evidence (current)

- Independent confirmation of the 4.11 refinements: **PASS**. Replication shows 130 → **116** effective exclusion assertions, the 14 removed candidates all empty, **no real pin lost**, HTML pins preserved, per-fixture guards green, and no candidate colliding with a covered form. The F2 wording was verified in the requirement, scenario, design and README.
- Final coordinated gates, all exit 0: core **6 files / 99 tests** + permanent Node smoke (30 differential cases, 12,648 exhaustive combinations, 178 encoded credential texts, 116 exclusion assertions), isomorphic **125 tests**, Expo **146 tests**, Inku Kami **368 tests** with typecheck, lint (351 files) and strict Knip. Logs: `active-specs-verify/*-final3.log` in `/tmp/inku-apk6-backup.mQ8ply`.
- `openspec validate fix-git-diagnostic-redaction --strict` and `openspec validate --specs` (**2 passed, 0 failed**) pass without warnings; Inku Kami specs **15 passed, 0 failed** (pre-existing long-text warnings only). `git diff --check` clean in js-libs and Inku Kami; sensitive-pattern scan over every changed file reports no real secret (fixtures only, `example.invalid` URLs).
- **Native gate re-evaluation still required:** the runtime changed after the archived APK/device evidence, so that evidence is historical. No APK rebuild, device run, commit, push, publication, sync, archive or `PLAN.md` edit was performed; each requires its own explicit approval.
