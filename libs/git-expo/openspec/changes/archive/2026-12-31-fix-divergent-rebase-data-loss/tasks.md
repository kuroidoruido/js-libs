# Tasks

## 1. Composed-port regression gates

- [x] 1.1 After both companion changes are applied, remove the Expo divergent setup's `configureRepoUser` call and unused helper and identify the clean rebase test as a no-configuration gate; verify `pnpm exec vitest run src/integration/divergent.spec.ts -t 'divergent histories'` passes through the unchanged composed delegation with both local and remote changes present.
- [x] 1.2 Replace the Expo conflict test's remote-tip/manual-recovery expectations with automatic pre-pull restoration and delete its manual `writeRef`/`checkout` block; verify `pnpm exec vitest run src/integration/divergent.spec.ts -t 'conflicting edit'` passes and asserts `localOid`, local history, and local worktree contents immediately after the failed pull.

## 2. Documentation and package gates

- [x] 2.1 Update the Expo README's integration identity/recovery wording to reference the inherited fallback and automatic restoration; verify it no longer presents explicit test user configuration or manual restoration as required and `pnpm pretty` passes.
- [x] 2.2 Run `pnpm test && pnpm typecheck && pnpm lint && pnpm pretty` from `libs/git-expo`; verify all pure-Node composed integration, delegation, Node smoke/build, type, lint, and formatting gates pass with no delegation-source or unrelated-file changes.
