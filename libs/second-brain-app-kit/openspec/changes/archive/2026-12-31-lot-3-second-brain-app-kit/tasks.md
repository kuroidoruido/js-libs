# Tasks

## 1. Package scaffold and local OpenSpec

- [x] 1.1 Create `package.json` for `@anthonypena/second-brain-app-kit` version `0.1.0` with ESM root and `./expo` exports, `sideEffects: false`, runtime dependencies on `git-core` and `git-expo` using `workspace:*`, build/test/typecheck/lint/pretty/openspec scripts and package-local tooling; verify installation succeeds and the workspace-root manifest is unchanged.
- [x] 1.2 Add strict TypeScript, tsup, ESLint and Prettier configuration with root and Expo entries and externalized `@anthonypena/*` imports; verify typecheck and build emit both entry points and declarations.
- [x] 1.3 Create the initial `README.md` with experimental `0.1.0` status, npm and local `file://`/`npm link` installation, limits, validation commands and local OpenSpec location; verify required headings and commands match `package.json`, leaving API details to their implementation groups.

## 2. Application contracts

- [x] 2.1 Implement the abstract `ConfigAdapter` and `MarkdownDocumentAdapter` ports with the exact design signatures, discriminated config results and `string | null` rejected-edit results, exported from the root without Angular, Expo, React Native or PAL imports; verify fake-adapter contract tests run in plain Node and preserve `null` without storage I/O.
- [x] 2.2 Implement the read-only `SettingsSection` descriptor with `id`, `label`, `preferenceKey` and application-owned metadata; verify tests prove stable identity, preference mapping and metadata preservation without loading UI runtimes.
- [x] 2.3 Add tests proving document parsing and command effects remain application-owned, and document the three contracts with an executable fake-adapter example; verify the targeted tests and README example pass.

## 3. Canonical configuration codec

- [x] 3.1 Implement canonical types and minimal version-1 decode/encode operations for every required top-level field; verify a minimal document round-trip preserves all required values.
- [x] 3.2 Implement repository and project validation for required fields, unique repository ids, primary/project references and `(repository, path)` project identity; verify two-project, duplicate-id and dangling-reference tests pass with exact field paths.
- [x] 3.3 Implement opaque credential envelope preservation and credential-reference validation without encryption, decryption or cryptographic parameter interpretation; verify fake-payload round-trip and dangling-credential tests pass.
- [x] 3.4 Preserve unknown root and nested fields, array order and application-owned preferences without interpreting PAL keys; verify nested-extension and different-preference-shape round-trip tests pass.
- [x] 3.5 Implement stable path-scoped codec errors for missing or unsupported versions, malformed known fields, duplicate ids and dangling references; verify absent `version` fails at `version` and errors never contain fake ciphertext, envelope payloads or resolved credentials.
- [x] 3.6 Document the concrete version-1 schema, reference rules, preservation semantics, errors and a fake-only executable example in `README.md`; verify the example test and schema documentation match the implementation.

## 4. Repository registry and Expo composition

- [x] 4.1 Implement registry construction, repository-id factory caching and `(repository, path)` project lookup with not-found outcomes; verify same-repository projects share one handle, different ids remain independent and unknown paths create nothing.
- [x] 4.2 Implement the injected credential resolver port using repository and credential ids only, with safe resolver failures and no envelope-payload interpretation; verify fake-resolver, failure-isolation and redaction tests pass.
- [x] 4.3 Implement repository synchronization handles through shared `git-core` workflows and sync-all outcome collection without fail-fast cancellation or duplicated Git algorithms; verify one repository can fail while another completes successfully and custom `branch`/`remoteName` values reach the workflow unchanged.
- [x] 4.4 Implement the separate `./expo` factory with injected Expo filesystem/path options, explicit `remoteName` and credential resolver, delegating composition to `git-expo` and workflows to `git-core`; verify fake composition tests pass, operation context is propagated and root imports load no Expo module.
- [x] 4.5 Document registry lookup, instance reuse, credential resolution, synchronization isolation, the Expo entry and current lot-3 limits with executable examples; verify targeted tests and README examples pass.

## 5. Integrated package validation

- [x] 5.1 Finalize root and Expo public exports and smoke-test both built ESM entry points with fakes; verify declarations are emitted and source plus built scans prove neither entry imports PAL or another business format, no forbidden root runtime is loaded and no real secret appears in artifacts or logs.
- [x] 5.2 Run `pnpm --filter @anthonypena/second-brain-app-kit build`, `test`, `typecheck`, `lint` and `pretty`; verify every command exits 0 and record actual results under “Validation evidence”.
- [x] 5.3 Create a tarball with `pnpm pack --pack-destination /tmp` and inspect it; verify README, metadata, both ESM entries and declarations are present, fixtures and real secrets are absent, and no publication command runs.
- [x] 5.4 Run `openspec validate lot-3-second-brain-app-kit --strict` and review the complete diff/status; verify validation passes, only intended package and workspace-lockfile changes are present, and no commit was created, recording evidence under “Validation evidence”.

## Validation evidence

- **5.1 — passed.** `pnpm --filter @anthonypena/second-brain-app-kit build` exited 0 and emitted both ESM entries and declarations. `node scripts/smoke-node.mjs` exited 0 after source/built import-graph scans, built root and Expo fake composition, a real `git-core` workflow with redaction, declaration checks and artifact scans. Logs: `/tmp/second-brain-app-kit-build.log` and `/tmp/second-brain-app-kit-smoke.log`. A separate Node scan of both logs found no high-confidence private-key, token, Bearer or credentialed-URL pattern; all fixture credentials use explicit fake markers.
- **5.2 — passed.** From `/home/anthony/Projet/js-libs`, the exact `build`, `test`, `typecheck`, `lint` and `pretty` commands all exited 0. `test` passed 9 files / 47 tests and then rebuilt and passed the plain-Node smoke test. The final two tests cover the independent-review suggestions for branch-resolver rejection and malformed resolver credentials. Logs: `/tmp/second-brain-app-kit-gate-build.log`, `/tmp/second-brain-app-kit-gate-test.log`, `/tmp/second-brain-app-kit-gate-typecheck.log`, `/tmp/second-brain-app-kit-gate-lint.log` and `/tmp/second-brain-app-kit-gate-pretty.log`. A Node scan of all five logs found no high-confidence secret pattern.
- **5.3 — passed.** `pnpm pack --pack-destination /tmp` created `/tmp/anthonypena-second-brain-app-kit-0.1.0.tgz`; no publication command ran. The 11 extracted files were inspected under `/tmp/second-brain-app-kit-pack-inspect.k9poWv/package`: README, LICENSE, metadata, both ESM entries, declarations, shared chunk and maps are present. No source, test, fixture, OpenSpec, script, `.env` or `TODO.md` path is packed. Scans found no high-confidence secret pattern or distinctive test-fixture marker. The packed manifest normalizes `git-core` and `git-expo` to `0.2.0`; the source manifest remains `workspace:*`. Logs: `/tmp/second-brain-app-kit-pack.log` and `/tmp/second-brain-app-kit-pack-contents.txt`.
- **5.4 — passed.** `pnpm --filter @anthonypena/second-brain-app-kit exec openspec validate lot-3-second-brain-app-kit --strict` exited 0 with `Change 'lot-3-second-brain-app-kit' is valid` (`/tmp/second-brain-app-kit-openspec-validate.log`). Final status/diff review found only the intended new package and a 46-addition / 0-deletion `pnpm-lock.yaml` importer diff; unrelated transitive updates were removed. `pnpm install --frozen-lockfile` then passed supply-chain policy checks and reported the lockfile up to date. The offline attempt could not read policy metadata and was retried successfully online; logs are `/tmp/second-brain-app-kit-frozen-install.log` and `/tmp/second-brain-app-kit-frozen-install-online.log`. `git diff --check` is clean and final `dist` is byte-identical to the inspected tarball. Inku Kami contains only the six planned, unapplied `lot-3-app-kit-integration` artifacts. HEAD/reflog review shows no new commit in either repository (`js-libs` 49bc4478, `inku-kami` 3433ec77); no commit, push or publication was performed. An independent read-only review returned PASS with no critical findings; its two coverage suggestions are now permanent tests and its artifact-lag warning is cleared by this evidence. Final status and log-scan evidence: `/tmp/second-brain-app-kit-final-status.log` and `/tmp/second-brain-app-kit-final-log-scan.log`.

## Workflow follow-up

- Apply the separate `lot-3-app-kit-integration` change in Inku Kami using local `npm link` or `file://`, without production configuration or provider rewiring.
- Verify and archive both changes only after their required evidence is recorded, then update the lot-3 status in `PLAN.md`.
- Require lot 4 to open MODIFIED deltas for Inku Kami `git-sync` and `settings` before any production canonical-config migration; lot 3 leaves those specs unchanged.
- Keep credential cryptography and production migration in lot 4, and document lifecycle/scheduling/refresh orchestration in lot 5.
- Do not create a commit, push or npm publication without separate explicit approval.
