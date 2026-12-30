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
