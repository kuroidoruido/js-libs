# Tasks

## 1. Committer identity fallback

- [x] 1.1 Extend the mocked port fixtures and implement the conditional `getConfig`/`readCommit` fallback in `src/port.ts`; add absent-identity, email-only, explicit-name, empty-value, and fresh-timestamp argument gates, then verify `pnpm exec vitest run src/port.spec.ts` passes with only name/email supplied by the fallback and explicit `user.name` retaining transport resolution.

## 2. Real Node regression gates

- [x] 2.1 Remove the divergent suite's `configureRepoUser` call and unused helper, and make the clean divergent test explicitly exercise no repository identity; verify `pnpm exec vitest run src/integration/divergent.spec.ts -t 'divergent histories'` passes with both local and remote changes present.
- [x] 2.2 After the companion core change is applied, replace the conflict test's remote-tip and manual-restoration expectations with automatic pre-pull branch/worktree restoration; verify `pnpm exec vitest run src/integration/divergent.spec.ts -t 'conflicting edit'` passes and asserts `localOid`, local history, clean status, and local file contents.
- [x] 2.3 After the revised detached-HEAD core is applied, run `pnpm exec vitest run src/integration/divergent.spec.ts`; verify all three real Smart HTTP tests pass without repository user configuration, including clean rebase, automatic conflict restoration, and remote-advance retry, with no isomorphic source changes required.

## 3. Documentation and package gates

- [x] 3.1 Update the README's cherry-pick identity and integration sections with the conditional fallback, explicit-config priority, fresh timestamp, and automatic conflict recovery; verify no statement says the isomorphic tests still require explicit user configuration and `pnpm pretty` passes.
- [x] 3.2 Run `pnpm test && pnpm typecheck && pnpm lint && pnpm pretty` from `libs/git-isomorphic` after the revised core; verify all mocked, real detached-replay integration, Node smoke/build, type, lint, and formatting gates pass without changing unrelated files.
