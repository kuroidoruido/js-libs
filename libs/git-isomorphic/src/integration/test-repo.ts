import type { Credentials, DiagnosticEntry } from '@anthonypena/git-core';
import fs from 'node:fs';
import { appendFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'isomorphic-git/http/node';
import {
  createGitPort,
  createTracedHttp,
  type IsomorphicGitPort,
} from '../index';

/** Dummy credentials: the fixture server never challenges them. */
export const CREDS: Credentials = {
  username: 'fixture-user',
  password: 'FAKE_TOKEN_NOT_A_SECRET',
};

export const AUTHOR = { name: 'Fixture User', email: 'fixture@localhost' };

export interface TestRepo {
  port: IsomorphicGitPort;
  workdir: string;
  gitdir: string;
  entries: DiagnosticEntry[];
  resetRepository: () => Promise<void>;
}

/**
 * Compose the port over the Node filesystem and HTTP client against a fresh
 * temporary directory pair, with the traced HTTP wrapper observed.
 */
export async function makeTestRepo(
  root: string,
  id: string,
): Promise<TestRepo> {
  const workdir = join(root, id, 'work');
  const gitdir = join(root, id, 'repo.git');
  const entries: DiagnosticEntry[] = [];
  const diagnostics = {
    emit: (entry: DiagnosticEntry) => entries.push(entry),
  };
  const port = createGitPort({
    fs,
    http: createTracedHttp({ http, namespace: 'integration', diagnostics }),
    dir: workdir,
    gitdir,
    remoteName: 'origin',
    namespace: 'integration',
    diagnostics,
  });
  const resetRepository = async () => {
    await rm(gitdir, { recursive: true, force: true });
    await rm(workdir, { recursive: true, force: true });
    await mkdir(gitdir, { recursive: true });
    await mkdir(workdir, { recursive: true });
  };
  return { port, workdir, gitdir, entries, resetRepository };
}

export function makeWorkRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'git-isomorphic-work-'));
}

/**
 * Write the repo-local user identity isomorphic-git reads for committer names
 * (cherry-pick creates commits). Consumers own this configuration — the port
 * only executes primitives. The leading newline separates the section from a
 * config file that does not end with one.
 */
export function configureRepoUser(gitdir: string): Promise<void> {
  return appendFile(
    join(gitdir, 'config'),
    '\n[user]\n\tname = Fixture User\n\temail = fixture@localhost\n',
  );
}

export function removeWorkRoot(root: string): Promise<void> {
  return rm(root, { recursive: true, force: true });
}
