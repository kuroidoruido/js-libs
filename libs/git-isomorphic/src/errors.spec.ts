import { asPullError, asPushError, GitError } from '@anthonypena/git-core';
import { expect, test } from 'vitest';
import { toGitError } from './errors';

function httpError(statusCode: number, message = 'fixture http failure') {
  return Object.assign(new Error(message), { data: { statusCode } });
}

test('HTTP 401 and 403 map to auth, 404 to not-found, other statuses to network', () => {
  expect(toGitError(httpError(401)).kind).toBe('auth');
  expect(toGitError(httpError(403)).kind).toBe('auth');
  expect(toGitError(httpError(404)).kind).toBe('not-found');
  expect(toGitError(httpError(500)).kind).toBe('network');
  expect(toGitError(httpError(502)).kind).toBe('network');
});

test('recognizable transport failure messages map to network', () => {
  for (const message of [
    'Network request failed',
    'Failed to fetch',
    'NetworkError when attempting to fetch resource',
    'connect ECONNREFUSED 127.0.0.1:443',
    'getaddrinfo ENOTFOUND example.invalid',
    'EAI_AGAIN example.invalid',
  ]) {
    expect(toGitError(new Error(message)).kind).toBe('network');
  }
});

test('unclassified failures map to internal', () => {
  expect(toGitError(new Error('fixture unexpected')).kind).toBe('internal');
  expect(
    toGitError(Object.assign(new Error('missing'), { code: 'ENOENT' })).kind,
  ).toBe('internal');
  expect(toGitError('a plain string failure').kind).toBe('internal');
  expect(toGitError(undefined).kind).toBe('internal');
});

test('a conflict message wins over non-auth status-based mappings', () => {
  const raw = httpError(
    500,
    'Automatic merge failed with one or more merge conflicts in the following files: a.md.',
  );
  const err = toGitError(raw);
  expect(err.kind).toBe('conflict');
  expect(err.message).toBe(raw.message);
});

test('HTTP 401 and 403 remain auth failures even when their message mentions a conflict', () => {
  for (const statusCode of [401, 403]) {
    const raw = httpError(
      statusCode,
      'authentication conflict: bad credentials',
    );
    const err = toGitError(raw);
    expect(err.kind).toBe('auth');
    expect(err.message).toBe(raw.message);
    expect(err.cause).toBe(raw);
  }
});

test('the raw message and cause are preserved on the GitError', () => {
  const raw = httpError(403, 'fixture forbidden');
  const err = toGitError(raw);
  expect(err).toBeInstanceOf(GitError);
  expect(err.message).toBe('fixture forbidden');
  expect(err.cause).toBe(raw);
});

test('a structured PushRejectedError payload stays classifiable as a remote-advance conflict', () => {
  const raw = Object.assign(
    new Error(
      'Push rejected because it was not a simple fast-forward. Use "force: true" to override.',
    ),
    {
      name: 'PushRejectedError',
      code: 'PushRejectedError',
      data: { reason: 'not-fast-forward' },
    },
  );
  const err = toGitError(raw);
  expect(err.cause).toBe(raw);
  // The corrected git-core retry mapper classifies through the preserved cause.
  expect(asPushError(err)).toBe('conflict');
});

test('a structured GitPushError refs payload stays classifiable as a remote-advance conflict', () => {
  const raw = Object.assign(new Error('fixture push failed'), {
    name: 'GitPushError',
    code: 'GitPushError',
    data: {
      result: {
        refs: {
          'refs/heads/main': { ok: false, error: 'non-fast-forward' },
        },
      },
    },
  });
  const err = toGitError(raw);
  expect(err.cause).toBe(raw);
  expect(asPushError(err)).toBe('conflict');
});

test('conservative remote-advance wording stays classifiable without a structured payload', () => {
  const raw = new Error(
    'Push rejected: remote contains work that you do not have',
  );
  expect(asPushError(toGitError(raw))).toBe('conflict');
});

test('the corrected core retry mapper classifies mapped auth and network failures', () => {
  expect(asPushError(toGitError(httpError(403)))).toBe('auth');
  expect(asPushError(toGitError(httpError(401)))).toBe('auth');
  expect(asPushError(toGitError(new Error('Failed to fetch')))).toBe('network');
  expect(asPushError(toGitError(new Error('fixture unexpected')))).toBe(
    'network',
  );
});

test('the corrected core pull mapper classifies mapped conflict, auth and other failures', () => {
  expect(
    asPullError(
      toGitError(new Error('Automatic merge failed: conflict in a.md')),
    ),
  ).toBe('conflict');
  expect(asPullError(toGitError(httpError(403)))).toBe('auth');
  expect(asPullError(toGitError(new Error('fixture unexpected')))).toBe(
    'network',
  );
});

test('an unexpected failure surfaces its message and cause instead of a nullable result', () => {
  const raw = new Error('fixture disk failure');
  const err = toGitError(raw);
  expect(err.kind).toBe('internal');
  expect(err.message).toBe('fixture disk failure');
  expect(err.cause).toBe(raw);
});
