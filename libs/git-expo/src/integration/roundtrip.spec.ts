import { cloneRepository, pullRebase, push } from '@anthonypena/git-core';
import { createTracedHttp } from '@anthonypena/git-isomorphic';
import type { HttpClient } from 'isomorphic-git';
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
import type { LegacyFileSystem } from '../fs';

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

test('composed credential scopes redact filesystem diagnostics', async () => {
  const failure = () =>
    Promise.reject(
      new Error(`fixture failure for ${CREDS.username} with ${CREDS.password}`),
    );
  const legacyFs: LegacyFileSystem = {
    readAsStringAsync: failure,
    writeAsStringAsync: failure,
    makeDirectoryAsync: failure,
    deleteAsync: failure,
    readDirectoryAsync: failure,
    moveAsync: failure,
    getInfoAsync: failure,
  };
  repo = await makeExpoRepo('credential-redaction', { legacyFs });

  await expect(repo.port.fetch('main', CREDS)).rejects.toThrow();
  const serialized = JSON.stringify(repo.entries);
  expect(repo.entries.some((entry) => entry.scope === 'git.fs')).toBe(true);
  expect(serialized).not.toContain(CREDS.username);
  expect(serialized).not.toContain(CREDS.password);
});

test('composed credential scopes redact HTTP response previews', async () => {
  const oid = '0123456789abcdef0123456789abcdef01234567';
  const pktLine = (payload: string): string =>
    (payload.length + 4).toString(16).padStart(4, '0') + payload;
  // Valid protocol-v1 advertisement. The fake credentials are capabilities,
  // which the parser accepts and the trace captures in its bounded preview.
  const advertisement =
    pktLine('# service=git-upload-pack\n') +
    '0000' +
    pktLine(
      `${oid} HEAD\0${CREDS.username} ${CREDS.password} multi_ack symref=HEAD:refs/heads/main\n`,
    ) +
    pktLine(`${oid} refs/heads/main\n`) +
    '0000';
  const baseHttp: HttpClient = {
    request: async () => ({
      url: 'https://example.invalid/repo.git/info/refs',
      statusCode: 200,
      statusMessage: 'OK',
      headers: {
        'content-type': 'application/x-git-upload-pack-advertisement',
      },
      body: (async function* () {
        yield new TextEncoder().encode(advertisement);
      })(),
    }),
  };
  repo = await makeExpoRepo('http-credential-redaction', {
    createHttp: (diagnostics) =>
      createTracedHttp({
        http: baseHttp,
        namespace: 'integration',
        diagnostics,
      }),
  });

  const refs = await repo.port.listServerRefs(
    'https://example.invalid/repo.git',
    CREDS,
  );
  expect(refs.map((ref) => ref.ref)).toContain('HEAD');
  const httpEntry = repo.entries.find((entry) => entry.scope === 'git.http');
  expect(httpEntry).toBeDefined();
  expect(httpEntry?.details?.head).toContain('[redacted]');
  const serialized = JSON.stringify(repo.entries);
  expect(serialized).not.toContain(CREDS.username);
  expect(serialized).not.toContain(CREDS.password);
});
