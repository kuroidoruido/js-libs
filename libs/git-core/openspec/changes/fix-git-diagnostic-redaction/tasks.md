# Tasks

## 1. Shared diagnostic secret expansion

- [x] 1.1 Add the pure-TypeScript secret-expansion helper and unit tests for canonical, URI, double-URI, form, lowercase-percent, UTF-8/latin1, longest-first, deduplication, empty, supplementary-Unicode, and lone-surrogate inputs; verify with the focused Vitest file.
- [x] 1.2 Export the helper from the package root and expand raw secrets inside `emitDiagnostic`; implement earliest/longest single-pass redaction with final all-form verification and empty fallback; add recursive message/error/detail and marker-collision (`red`/`acted`, single-character, and recombination) regressions; verify with the focused helper/contracts Vitest files and typecheck.
- [x] 1.3 Document the shared helper and its supported representations in `README.md`; verify the documented import and behavior against the built package.

## 2. Credential-bearing workflow redaction

- [x] 2.1 Pass both credential fields in clone diagnostics and add regressions for `repoUsername`, URLs, errors, encoded forms, unchanged outcomes, unchanged port credentials, and an end-to-end `red`/`acted` marker-collision fallback; verify with the focused clone Vitest file.
- [x] 2.2 Pass both credential fields in pull-rebase and push diagnostics and add direct plus sync/retry regressions for canonical and encoded username/password leaks; verify with the focused sync Vitest file.
- [x] 2.3 Pass both credential fields in commit-and-sync phase and catch diagnostics while leaving credential-less `commitChanges` unchanged; add regressions and verify with the focused commit Vitest file.
- [x] 2.4 Update the workflow diagnostic documentation in `README.md` to state that both fields and `repoUsername` are redacted and document the safe-marker/empty-fallback behavior; verify the examples still run through their existing tests.

## 3. Coordinated package verification

- [x] 3.1 Add a permanent plain-Node smoke script covering built root exports, sync retry/redaction, built clone marker collisions, 30 differential UTF-8/URI cases and 12,648 deterministic secret/text combinations; add `test:node` to build and execute it and include it in `test`; update README and verify the exact counts with `pnpm run test:node`.
- [x] 3.2 Re-run the complete git-core test (Vitest plus the permanent Node smoke), typecheck, lint, Prettier, and build gates on the final corrected sources; record exact counts and successful commands in the change evidence.
- [x] 3.3 Run strict OpenSpec validation and inspect the final diff for requirement coverage, absence of real secrets or version changes, and preservation of pre-existing archive/spec work; record the result in the change evidence.

## Workflow follow-up

- Isomorphic task 6.5 now consumes the core helper; coordinated local gates and packs were regenerated in core → isomorphic → Expo → Inku Kami order. Registry, APK and new device-smoke evidence remain pending.
- Local coordinated version preparation is authorized and recorded in `verification.md` (core `0.1.2`, Isomorphic `0.1.1`, Expo `0.1.1`). Request separate explicit authorization for commits, push, publication, spec synchronization and archive; earlier published artifacts do not verify this change.
