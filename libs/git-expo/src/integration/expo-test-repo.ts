/**
 * Integration-test helper: compose the real `@anthonypena/git-expo/git` port
 * over a Node-backed LegacyFS fake rooted at a fresh temporary document
 * directory. Used only by the integration specs; not published.
 */
import type {
  DiagnosticEntry,
  DiagnosticObserver,
} from '@anthonypena/git-core';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HttpClient } from 'isomorphic-git';
import { createPaths } from '../paths';
import type { LegacyFileSystem } from '../fs';
import { createExpoGitPort, type ExpoGitPort } from '../git';
import { createNodeLegacyFs } from './node-legacy-fs';

/** Dummy credentials: the fixture server never challenges them. */
export const CREDS = {
  username: 'fixture-user',
  password: 'FAKE_TOKEN_NOT_A_SECRET',
};
export const AUTHOR = { name: 'Fixture User', email: 'fixture@localhost' };

export interface ExpoTestRepo {
  readonly port: ExpoGitPort;
  /** Real local document directory (plain path). */
  readonly documentDir: string;
  /** Real local worktree path. */
  readonly workDir: string;
  /** Real local bare Git directory path. */
  readonly gitDir: string;
  readonly entries: DiagnosticEntry[];
  readonly resetRepository: () => Promise<void>;
  readonly cleanup: () => Promise<void>;
}

/**
 * Compose the public `createExpoGitPort` factory over a Node-backed LegacyFS
 * fake. When `http` is omitted the factory's documented default (a traced
 * `isomorphic-git/http/web` client) is used.
 */
export async function makeExpoRepo(
  id: string,
  options?: {
    readonly http?: HttpClient;
    readonly createHttp?: (diagnostics: DiagnosticObserver) => HttpClient;
    readonly legacyFs?: LegacyFileSystem;
  },
): Promise<ExpoTestRepo> {
  const documentDir = await mkdtemp(join(tmpdir(), `git-expo-${id}-`));
  const documentDirectory = `file://${documentDir}/`;
  const paths = createPaths({ documentDirectory, repoDirName: 'notes' });
  const entries: DiagnosticEntry[] = [];
  const diagnostics: DiagnosticObserver = {
    emit: (entry) => entries.push(entry),
  };
  const http = options?.createHttp?.(diagnostics) ?? options?.http;
  const port = await createExpoGitPort({
    documentDirectory,
    repoDirName: 'notes',
    remoteName: 'origin',
    namespace: 'integration',
    legacyFs: options?.legacyFs ?? createNodeLegacyFs(),
    diagnostics,
    ...(http ? { http } : {}),
  });
  return {
    port,
    documentDir,
    workDir: paths.workDir,
    gitDir: paths.gitDir,
    entries,
    resetRepository: () => port.resetSandbox(),
    cleanup: () => rm(documentDir, { recursive: true, force: true }),
  };
}

/**
 * Write the repo-local user identity isomorphic-git reads for committer names
 * (cherry-pick creates commits). Consumers own this configuration — the port
 * only executes primitives. `gitDir` is the composed port's real local bare
 * Git directory.
 */
export function configureRepoUser(gitDir: string): Promise<void> {
  return appendFile(
    join(gitDir, 'config'),
    '\n[user]\n\tname = Fixture User\n\temail = fixture@localhost\n',
  );
}
