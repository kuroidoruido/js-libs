import { cloneRepository, pullRebase, push } from '@anthonypena/git-core';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  startSmartHttpFixture,
  type SmartHttpFixture,
} from './smart-http-fixture';
import {
  AUTHOR,
  CREDS,
  makeExpoRepo,
  type ExpoTestRepo,
} from './expo-test-repo';

// Real Node interoperability tests for the composed Expo Git port against a
// disposable local Smart HTTP remote, using a Node-backed LegacyFS fake and
// the factory's DEFAULT traced `isomorphic-git/http/web` client (omitted
// here on purpose to prove that default). No external network and no real
// credential is used. Requires the system Git (git http-backend) — see README.

let fixture: SmartHttpFixture;
let repo: ExpoTestRepo | undefined;

beforeEach(async () => {
  fixture = await startSmartHttpFixture();
});

afterEach(async () => {
  const results = await Promise.allSettled([
    fixture.stop(),
    repo?.cleanup() ?? Promise.resolve(),
  ]);
  const failures = results.flatMap((r) =>
    r.status === 'rejected' ? [r.reason] : [],
  );
  if (failures.length > 0)
    throw new AggregateError(failures, 'integration cleanup failed');
  repo = undefined;
});

test('clone then push round trip through the composed port with the default HTTP client', async () => {
  repo = await makeExpoRepo('roundtrip');
  const { port } = repo;
  const cloned = await cloneRepository(port, {
    remoteUrl: fixture.url,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
    resetRepository: repo.resetRepository,
  });
  expect(cloned).toEqual({ ok: true, branch: 'main' });

  // Local refs agree with the remote after the clone (repository integrity).
  const remoteMain = await fixture.remoteOid('refs/heads/main');
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(remoteMain);
  await expect(port.resolveRef('refs/remotes/origin/main')).resolves.toBe(
    remoteMain,
  );
  expect(await port.currentBranch()).toBe('main');
  expect(await port.listWorkFiles()).toEqual(['README.md']);
  // Worktree reads work through the composed nullable read and the real fs.
  await expect(port.readWorkFile('README.md')).resolves.toBe('# Fixture\n');
  await expect(readFile(join(repo.workDir, 'README.md'), 'utf8')).resolves.toBe(
    '# Fixture\n',
  );
  // The default traced HTTP wrapper emitted real completion entries.
  expect(
    repo.entries.some(
      (entry) => entry.scope === 'git.http' && entry.message === 'info/refs',
    ),
  ).toBe(true);

  // A new local commit pushed through git-core, written via the composed
  // worktree operations.
  await port.writeWorkFile('notes.md', 'hello\n');
  await port.addFile('notes.md');
  await port.commit('Add notes', AUTHOR);
  const localOid = await port.resolveRef('refs/heads/main');
  expect(localOid).not.toBe(remoteMain);

  const pushed = await push(port, {
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
  });
  expect(pushed).toEqual({ ok: true });

  // The remote received the pushed commit and local/remote refs agree.
  await expect(fixture.remoteOid('refs/heads/main')).resolves.toBe(localOid);
  await expect(port.resolveRef('refs/remotes/origin/main')).resolves.toBe(
    localOid,
  );
  const remoteLog = await fixture.remoteGit([
    'log',
    '--format=%s',
    'refs/heads/main',
  ]);
  expect(remoteLog).toContain('Add notes');
  expect(remoteLog).toContain('Initial fixture commit');
});

test('fetch round trip: a remote advance fast-forwards the local branch', async () => {
  repo = await makeExpoRepo('fetch');
  const { port } = repo;
  const cloned = await cloneRepository(port, {
    remoteUrl: fixture.url,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
    resetRepository: repo.resetRepository,
  });
  expect(cloned).toEqual({ ok: true, branch: 'main' });

  const advancedOid = await fixture.seedCommit(
    'remote.md',
    'remote change\n',
    'Remote advance',
  );
  const pulled = await pullRebase(port, {
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
  });
  expect(pulled).toEqual({ ok: true, result: 'fast-forward' });
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(advancedOid);
  await expect(port.readWorkFile('remote.md')).resolves.toBe('remote change\n');
});

test('sandbox reset leaves both empty directories ready before a clone', async () => {
  repo = await makeExpoRepo('reset');
  const { port } = repo;
  // resetSandbox is idempotent and leaves the Git and worktree directories ready.
  await port.resetSandbox();
  await port.resetSandbox();
  const cloned = await cloneRepository(port, {
    remoteUrl: fixture.url,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
    resetRepository: repo.resetRepository,
  });
  expect(cloned).toEqual({ ok: true, branch: 'main' });
  expect(await port.listWorkFiles()).toEqual(['README.md']);
});
