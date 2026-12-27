import { asPullError, asPushError } from '@anthonypena/git-core';
import { expect, test } from 'vitest';
import {
  createGitPort,
  createTracedHttp,
  toGitError,
  type GitFsClient,
  type HttpClient,
} from './index';

// This file runs the README "Import and example" snippet verbatim (imports
// aside): a runnable fake-filesystem/HTTP example with no Inku Kami default.

test('README example: compose the port with fake filesystem/HTTP clients', async () => {
  // A fake promises-style filesystem: every path is missing (ENOENT).
  const enoent = () =>
    Object.assign(new Error('ENOENT: no such file or directory'), {
      code: 'ENOENT',
    });
  const fakeFs: GitFsClient = {
    promises: {
      readFile: async () => {
        throw enoent();
      },
      writeFile: async () => {},
      unlink: async () => {},
      readdir: async () => [],
      mkdir: async () => {},
      rmdir: async () => {},
      stat: async () => {
        throw enoent();
      },
      lstat: async () => {
        throw enoent();
      },
    },
  };

  // A fake HTTP client serving one canned Smart HTTP ref advertisement.
  const OID = '0123456789abcdef0123456789abcdef01234567';
  const pktLine = (payload: string) =>
    (payload.length + 4).toString(16).padStart(4, '0') + payload;
  const advertisement =
    pktLine('# service=git-upload-pack\n') +
    '0000' +
    pktLine(`${OID} HEAD\0multi_ack symref=HEAD:refs/heads/main\n`) +
    pktLine(`${OID} refs/heads/main\n`) +
    '0000';
  const fakeHttp: HttpClient = {
    request: async (req) => ({
      url: req.url,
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

  // Compose the traced HTTP wrapper, then the port, with caller-owned identity.
  const entries: string[] = [];
  const diagnostics = {
    emit: (entry: { namespace: string; scope: string; message: string }) =>
      entries.push(`${entry.namespace} ${entry.scope} ${entry.message}`),
  };
  const port = createGitPort({
    fs: fakeFs,
    http: createTracedHttp({ http: fakeHttp, namespace: 'docs', diagnostics }),
    dir: '/tmp/docs/work',
    gitdir: '/tmp/docs/repo.git',
    remoteName: 'upstream',
    namespace: 'docs',
    diagnostics,
  });

  // Remote discovery runs against the fake HTTP client.
  await expect(
    port.listServerRefs('https://example.invalid/docs.git', {
      username: 'fixture',
      password: 'FAKE_TOKEN_NOT_A_SECRET',
    }),
  ).resolves.toEqual([
    { ref: 'HEAD', oid: OID },
    { ref: 'refs/heads/main', oid: OID },
  ]);
  // The traced wrapper emitted one redacted completion entry.
  expect(entries).toEqual(['docs git.http info/refs']);

  // Nullable lookups normalize a missing local repository to null.
  await expect(port.resolveRefOrNull('refs/heads/main')).resolves.toBeNull();

  // Non-nullable primitives surface a git-core GitError with the raw cause.
  await expect(port.listWorkFiles()).rejects.toMatchObject({
    name: 'GitError',
  });

  // Raw transport failures map onto git-core GitError values.
  const mapped = toGitError(
    Object.assign(new Error('fixture forbidden'), {
      data: { statusCode: 403 },
    }),
  );
  expect(mapped.kind).toBe('auth');
  expect(mapped.message).toBe('fixture forbidden');
});

test('README example: error-mapping snippet classifies through git-core', () => {
  // A structured non-fast-forward rejection…
  const rejected = toGitError(
    Object.assign(
      new Error('Push rejected because it was not a simple fast-forward.'),
      {
        name: 'PushRejectedError',
        code: 'PushRejectedError',
        data: { reason: 'not-fast-forward' },
      },
    ),
  );
  expect(asPushError(rejected)).toBe('conflict');

  // …and a failed remote ref update inside a GitPushError-style payload.
  const refsFailed = toGitError(
    Object.assign(new Error('fixture push failed'), {
      name: 'GitPushError',
      data: {
        result: {
          refs: { 'refs/heads/main': { ok: false, error: 'non-fast-forward' } },
        },
      },
    }),
  );
  expect(asPushError(refsFailed)).toBe('conflict');
  expect(
    asPushError(
      toGitError(
        Object.assign(new Error('denied'), { data: { statusCode: 403 } }),
      ),
    ),
  ).toBe('auth');
  expect(
    asPullError(
      toGitError(new Error('Automatic merge failed: conflict in a.md')),
    ),
  ).toBe('conflict');
});
