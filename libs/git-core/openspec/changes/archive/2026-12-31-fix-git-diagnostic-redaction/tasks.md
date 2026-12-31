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

## 4. Verification corrective round

- [x] 4.1 Close the standard form-encoded and free-text metadata credential leaks, add focused regressions, and align the delta/design with standard form, lowercase form and scope/namespace behavior while documenting fixed-schema exclusions.
- [x] 4.2 Add independent URLSearchParams and encodeURI-exclusion oracles to the permanent Node smoke, strengthen free-text metadata assertions, and document that raw `CloneOutcome.detail` must be sanitized by callers before logging.
- [x] 4.3 Synchronize the updated `git-workflows` delta to the main spec and mark the clean-registry, Inku Kami 6.3 and corrective APK/device statuses done where they are completed and archived, while keeping this change's own archive separate.
- [x] 4.4 Re-run the coordinated core → isomorphic → Expo → Inku Kami gates and an independent adversarial review, record exact evidence, and flag the required native-gate re-evaluation without rebuilding or publishing without separate approval.
- [x] 4.5 Close the adversarial findings on encoded forms: add lowercase URI and lowercase legacy forms to the shared expansion, close the bigint sanitization bypass, and add focused Vitest regressions.
- [x] 4.6 Harden the permanent Node smoke: independent oracles in both directions, coverage assertions outside the throwing-encoder `try`, an encoded credential text sweep, non-string primitive inspection, a raw `CloneOutcome.detail` case, pinned exclusions (mixed percent-case, double `encodeURI`, hybrid, unreserved-encoded), and mutation proofs that each gate fails when the corresponding protection is removed.
- [x] 4.7 Clarify the credential-less API scope (`commitChanges`, `WriteScheduler`), document exclusions, non-string handling and raw `CloneOutcome.detail`, and synchronize the delta (one modified and two added requirements) to the main spec without new validation warnings.
- [x] 4.10 Close the round-3 counter-review: cover the lowercase double standard form (N7), pin inner-lowercase doubles on both double bases (N1) and HTML entities (N3), scope the pin claim to the covered bases (N2/N5), and correct the README/design/verification statements that overclaimed.
- [x] 4.11 Apply the final review refinements: skip empty exclusion candidates (F1), correct the mixed-case double wording (F2), and record the PASS evidence (F3).
- [x] 4.8 Re-run the coordinated core → isomorphic → Expo → Inku Kami gates, obtain an independent adversarial re-review of the fixed vectors and gate blind spots, and record exact evidence, including the required native-gate re-evaluation without rebuilding or publishing without separate approval.
- [x] 4.9 Close the counter-review findings: cover lowercase canonical, legacy URI and double standard forms, export the collision-safe `redactDiagnosticText` helper for raw caller text, scope the requirement text to the exact covered list, pin every excluded family on every covered base with per-fixture non-vacuity guards, and record numeric details as an accepted residual limit with their concrete vector.

## Workflow follow-up

- ~~Isomorphic task 6.5 now consumes the core helper; coordinated local gates and packs were regenerated in core → isomorphic → Expo → Inku Kami order.~~ **Done and archived (task 4.3):** the clean registry gate (Inku Kami task 6.3), the corrective APK/device gate with the explicit manual user result (task 6.4) and task 6.5 closure are complete, and the integration change is archived at `inku-kami/openspec/changes/archive/2026-12-30-lot-2-git-adapters-integration/` (21/21 tasks). The `git-workflows` delta is synchronized to the main spec. This change's own archive remains separate and requires its own explicit approval; because the runtime changed after the archived native evidence, the native gate must be re-evaluated before any future release.
- Local coordinated version preparation was authorized and recorded in `verification.md` (core `0.1.2`, Isomorphic `0.1.1`, Expo `0.1.1`). That local-only authorization is historical after the separately approved publication recorded below.
- **Coordinated publication completed on 2026-12-30 under separate explicit approval:** core `c5398f3c62b7429bedd87748c3a6f0f6f0d30a2f` / CI `52691385982` / npm `0.1.2`; Isomorphic `1ed119c641025903bb4acd5a2f4c31dd9c943728` / CI `52691840906` / npm `0.1.1`; Expo `5d28ab8794bbcd1ef652a685271c709c5f9e45e9` / CI `52692337268` / npm `0.1.1`. Every CI run succeeded and every registry tarball matched its validated local pack byte-for-byte. Evidence: `/tmp/js-libs-release-execution-report.md`.
- Clean registry consumption in Inku Kami, task 6.3 completion, corrective APK/device smoke, spec synchronization and archive still require their separate explicit approvals; this documentation edit does not grant them.
