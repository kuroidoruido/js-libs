import {
  asPushError,
  cloneRepository,
  pullRebase,
  push,
  syncRepository,
} from '@anthonypena/git-core';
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
  configureRepoUser,
  makeTestRepo,
  makeWorkRoot,
  removeWorkRoot,
} from './test-repo';

// Real divergent-history, rebase-conflict and remote-advance retry tests
// against a disposable local Smart HTTP remote. No external network and no
// real credential is used. Requires the system Git (git http-backend).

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

async function clone(workRootId: string) {
  const repo = await makeTestRepo(workRoot, workRootId);
  const cloned = await cloneRepository(repo.port, {
    remoteUrl: fixture.url,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
    resetRepository: repo.resetRepository,
  });
  expect(cloned).toEqual({ ok: true, branch: 'main' });
  // The consumer-owned repo identity cherry-pick reads for the committer.
  await configureRepoUser(repo.gitdir);
  return repo;
}

test('divergent histories rebase cleanly and the rebased head pushes', async () => {
  const { port, workdir } = await clone('divergent');

  // Local-only commit on one file.
  await writeFile(join(workdir, 'local.md'), 'local work\n');
  await port.addFile('local.md');
  await port.commit('Local work', AUTHOR);

  // Remote advance on a different file.
  const remoteOid = await fixture.seedCommit(
    'remote.md',
    'remote work\n',
    'Remote work',
  );

  const pulled = await pullRebase(port, {
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
  });
  expect(pulled).toEqual({ ok: true, result: 'rebased' });

  // Both histories are present locally, newest first.
  const messages = (await port.log('refs/heads/main')).map((c) => c.message);
  expect(messages).toContain('Local work');
  expect(messages).toContain('Remote work');
  expect(messages).toContain('Initial fixture commit');
  await expect(readFile(join(workdir, 'local.md'), 'utf8')).resolves.toBe(
    'local work\n',
  );
  await expect(readFile(join(workdir, 'remote.md'), 'utf8')).resolves.toBe(
    'remote work\n',
  );

  // The rebased head descends from the remote advance and pushes cleanly.
  const headOid = await port.resolveRef('refs/heads/main');
  expect(headOid).not.toBe(remoteOid);
  const pushed = await push(port, {
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
  });
  expect(pushed).toEqual({ ok: true });
  await expect(fixture.remoteOid('refs/heads/main')).resolves.toBe(headOid);
  const remoteLog = await fixture.remoteGit([
    'log',
    '--format=%s',
    'refs/heads/main',
  ]);
  expect(remoteLog).toContain('Local work');
  expect(remoteLog).toContain('Remote work');
});

test('a conflicting edit surfaces a conflict, keeps the pre-pull commit readable, and aborts cleanly', async () => {
  const { port, workdir } = await clone('conflict');

  // Local edit of the tracked file; capture the pre-pull commit OID.
  await writeFile(join(workdir, 'README.md'), 'local content\n');
  await port.addFile('README.md');
  await port.commit('Local edit', AUTHOR);
  const localOid = await port.resolveRef('refs/heads/main');

  // Conflicting remote edit of the same file.
  const remoteOid = await fixture.seedCommit(
    'README.md',
    'remote content\n',
    'Remote edit',
  );

  const pulled = await pullRebase(port, {
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
  });
  expect(pulled).toEqual({ ok: false, error: 'conflict' });

  // Branch/ref state: pullRebase moved the branch to the remote tip before
  // replaying, and the failed replay left it there.
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(remoteOid);
  await expect(port.currentBranch()).resolves.toBe('main');

  // Index/worktree state observed for this isomorphic-git version: the failed
  // replay left both clean at the branch tip (no conflict markers written).
  expect(await port.statusMatrix()).toEqual([['README.md', 1, 1, 1]]);
  await expect(readFile(join(workdir, 'README.md'), 'utf8')).resolves.toBe(
    'remote content\n',
  );

  // The pre-pull local commit remains resolvable and readable, while the
  // branch history is the remote one.
  const localLog = await port.log(localOid);
  expect(localLog[0]).toMatchObject({ oid: localOid, message: 'Local edit' });
  expect(localLog.map((c) => c.message)).toContain('Initial fixture commit');
  expect((await port.log('refs/heads/main')).map((c) => c.message)).toEqual([
    'Remote edit',
    'Initial fixture commit',
  ]);

  // Clean abort: a forced checkout of the branch restores a consistent state.
  await port.checkout('main');
  expect(await port.statusMatrix()).toEqual([['README.md', 1, 1, 1]]);
  await expect(readFile(join(workdir, 'README.md'), 'utf8')).resolves.toBe(
    'remote content\n',
  );
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(remoteOid);

  // Retry path: the captured pre-pull OID restores the local state on demand.
  await port.writeRef('refs/heads/main', localOid, { force: true });
  await port.checkout('main');
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(localOid);
  expect((await port.log('refs/heads/main'))[0]).toMatchObject({
    oid: localOid,
    message: 'Local edit',
  });
  await expect(readFile(join(workdir, 'README.md'), 'utf8')).resolves.toBe(
    'local content\n',
  );
});

test('syncRepository retries exactly once when the remote advances mid-push', async () => {
  const { port, workdir } = await clone('retry');

  // Local-only commit.
  await writeFile(join(workdir, 'local.md'), 'local work\n');
  await port.addFile('local.md');
  await port.commit('Local work', AUTHOR);

  // Advance the remote between the first fetch and the first push.
  const basePush = port.push.bind(port);
  let pushes = 0;
  let firstRejection: unknown;
  port.push = async (ref, creds, options) => {
    pushes += 1;
    if (pushes === 1) {
      await fixture.seedCommit(
        'advance.md',
        'remote advanced\n',
        'Remote advance',
      );
    }
    try {
      return await basePush(ref, creds, options);
    } catch (err) {
      if (pushes === 1) firstRejection = err;
      throw err;
    }
  };

  const outcome = await syncRepository(port, {
    branch: 'main',
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
  });

  // Exactly one automatic retry, and it succeeded after rebasing.
  expect(pushes).toBe(2);
  expect(outcome).toEqual({ ok: true, result: 'rebased' });

  // The first rejection was a structured remote-advance conflict whose
  // payload survived the port-boundary error mapping.
  expect(firstRejection).toMatchObject({ name: 'GitError' });
  expect(asPushError(firstRejection)).toBe('conflict');
  const cause = (firstRejection as { cause?: unknown }).cause as {
    name?: string;
    data?: { reason?: string };
  };
  expect(cause?.name).toBe('PushRejectedError');
  expect(cause?.data?.reason).toBe('not-fast-forward');

  // The remote received the rebased history and refs agree.
  const headOid = await port.resolveRef('refs/heads/main');
  await expect(fixture.remoteOid('refs/heads/main')).resolves.toBe(headOid);
  const remoteLog = await fixture.remoteGit([
    'log',
    '--format=%s',
    'refs/heads/main',
  ]);
  expect(remoteLog).toContain('Local work');
  expect(remoteLog).toContain('Remote advance');
});
