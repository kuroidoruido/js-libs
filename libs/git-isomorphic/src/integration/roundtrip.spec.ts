import { cloneRepository, pullRebase, push } from '@anthonypena/git-core';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  startSmartHttpFixture,
  type SmartHttpFixture,
} from './smart-http-fixture';
import {
  AUTHOR,
  CREDS,
  makeTestRepo,
  makeWorkRoot,
  removeWorkRoot,
} from './test-repo';

// Real Node interoperability tests against a disposable local Smart HTTP
// remote: no external network and no real credential is used. Requires the
// system Git (git http-backend) — see README.

let fixture: SmartHttpFixture;
let workRoot: string;

beforeEach(async () => {
  fixture = await startSmartHttpFixture();
  workRoot = await makeWorkRoot();
});

afterEach(async () => {
  // Both cleanups run even when one fails; failures are aggregated and
  // reported instead of skipping the other cleanup.
  const results = await Promise.allSettled([
    fixture?.stop() ?? Promise.resolve(),
    workRoot ? removeWorkRoot(workRoot) : Promise.resolve(),
  ]);
  const failures = results.flatMap((result) =>
    result.status === 'rejected' ? [result.reason] : [],
  );
  if (failures.length > 0) {
    throw new AggregateError(failures, 'integration cleanup failed');
  }
});

test('clone then push round trip: the remote receives the pushed commit and refs stay consistent', async () => {
  const { port, workdir, entries, resetRepository } = await makeTestRepo(
    workRoot,
    'roundtrip',
  );
  const cloned = await cloneRepository(port, {
    remoteUrl: fixture.url,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
    resetRepository,
  });
  expect(cloned).toEqual({ ok: true, branch: 'main' });

  // Local refs agree with the remote after the clone.
  const remoteMain = await fixture.remoteOid('refs/heads/main');
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(remoteMain);
  await expect(port.resolveRef('refs/remotes/origin/main')).resolves.toBe(
    remoteMain,
  );
  expect(await port.currentBranch()).toBe('main');
  expect(await port.listWorkFiles()).toEqual(['README.md']);
  await expect(readFile(join(workdir, 'README.md'), 'utf8')).resolves.toBe(
    '# Fixture\n',
  );
  // The traced HTTP wrapper emitted real completion entries.
  expect(
    entries.some(
      (entry) => entry.scope === 'git.http' && entry.message === 'info/refs',
    ),
  ).toBe(true);

  // A new local commit pushed through git-core.
  await writeFile(join(workdir, 'notes.md'), 'hello\n');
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
  const { port, workdir, resetRepository } = await makeTestRepo(
    workRoot,
    'fetch',
  );
  const cloned = await cloneRepository(port, {
    remoteUrl: fixture.url,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
    resetRepository,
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
  await expect(readFile(join(workdir, 'remote.md'), 'utf8')).resolves.toBe(
    'remote change\n',
  );
});
