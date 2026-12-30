import {
  asPushError,
  cloneRepository,
  pullRebase,
  push,
  syncRepository,
} from '@anthonypena/git-core';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  startSmartHttpFixture,
  type SmartHttpFixture,
} from './smart-http-fixture';
import {
  AUTHOR,
  CREDS,
  configureRepoUser,
  makeExpoRepo,
  type ExpoTestRepo,
} from './expo-test-repo';

// Real divergent-history, rebase-conflict and remote-advance retry tests for
// the composed Expo Git port against a disposable local Smart HTTP remote,
// using a Node-backed LegacyFS fake and the default traced web HTTP client.
// No external network and no real credential is used. Requires the system Git.

let fixture: SmartHttpFixture;
let repo: ExpoTestRepo | undefined;

beforeEach(async () => {
  fixture = await startSmartHttpFixture();
});

afterEach(async () => {
  const results = await Promise.allSettled([
    fixture?.stop() ?? Promise.resolve(),
    repo?.cleanup() ?? Promise.resolve(),
  ]);
  const failures = results.flatMap((r) =>
    r.status === 'rejected' ? [r.reason] : [],
  );
  if (failures.length > 0)
    throw new AggregateError(failures, 'integration cleanup failed');
  repo = undefined;
});

async function clone(id: string): Promise<ExpoTestRepo> {
  const r = await makeExpoRepo(id);
  const cloned = await cloneRepository(r.port, {
    remoteUrl: fixture.url,
    credentials: CREDS,
    remoteName: 'origin',
    namespace: 'integration',
    resetRepository: r.resetRepository,
  });
  expect(cloned).toEqual({ ok: true, branch: 'main' });
  // The consumer-owned repo identity cherry-pick reads for the committer.
  await configureRepoUser(r.gitDir);
  return r;
}

test('divergent histories rebase cleanly through the composed port and the rebased head pushes', async () => {
  repo = await clone('divergent');
  const { port } = repo;

  // Local-only commit on one file, written via the composed worktree ops.
  await port.writeWorkFile('local.md', 'local work\n');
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
  await expect(port.readWorkFile('local.md')).resolves.toBe('local work\n');
  await expect(port.readWorkFile('remote.md')).resolves.toBe('remote work\n');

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
});

test('a conflicting edit surfaces a conflict, keeps the pre-pull commit readable, and aborts cleanly', async () => {
  repo = await clone('conflict');
  const { port } = repo;

  // Local edit of the tracked file; capture the pre-pull commit OID.
  await port.writeWorkFile('README.md', 'local content\n');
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

  // Branch/ref state: pullRebase moved the branch to the remote tip before replaying.
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(remoteOid);
  await expect(port.currentBranch()).resolves.toBe('main');

  // The pre-pull local commit remains resolvable and readable.
  const localLog = await port.log(localOid);
  expect(localLog[0]).toMatchObject({ oid: localOid, message: 'Local edit' });
  expect((await port.log('refs/heads/main')).map((c) => c.message)).toEqual([
    'Remote edit',
    'Initial fixture commit',
  ]);

  // Clean abort: a forced checkout of the branch restores a consistent state.
  await port.checkout('main');
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(remoteOid);
  await expect(port.readWorkFile('README.md')).resolves.toBe(
    'remote content\n',
  );

  // Retry path: the captured pre-pull OID restores the local state on demand.
  await port.writeRef('refs/heads/main', localOid, { force: true });
  await port.checkout('main');
  await expect(port.resolveRef('refs/heads/main')).resolves.toBe(localOid);
  await expect(port.readWorkFile('README.md')).resolves.toBe('local content\n');
});

test('syncRepository retries exactly once when the remote advances mid-push', async () => {
  repo = await clone('retry');
  const { port } = repo;

  // Local-only commit.
  await port.writeWorkFile('local.md', 'local work\n');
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

  // The first rejection was a structured remote-advance conflict whose payload
  // survived the port-boundary error mapping through the composed delegation.
  expect(firstRejection).toMatchObject({ name: 'GitError' });
  expect(asPushError(firstRejection)).toBe('conflict');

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
