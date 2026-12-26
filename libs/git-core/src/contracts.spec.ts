import { describe, expect, it, vi } from 'vitest';
import { GitPort } from './contracts';
import { emitDiagnostic } from './diagnostics';
import { asPullError, asPushError, GitError } from './errors';
import { FakeGitPort } from './testing/fake-git-port';

/** Structural fixture mirroring the transport PushRejectedError payload shape. */
function pushRejectedFixture(reason: string, message?: string) {
  const error = new Error(
    message ??
      (reason === 'not-fast-forward'
        ? 'Push rejected because it was not a simple fast-forward. Use "force: true" to override.'
        : 'Push rejected because tag already exists. Use "force: true" to override.'),
  );
  error.name = 'PushRejectedError';
  return Object.assign(error, {
    code: 'PushRejectedError',
    data: { reason },
  });
}

/** Structural fixture mirroring the transport GitPushError payload shape. */
function gitPushErrorFixture(
  refs: Record<string, { ok: boolean; error?: string }>,
  message?: string,
) {
  const prettyDetails = Object.entries(refs)
    .filter(([, value]) => !value.ok)
    .map(([ref, value]) => `\n  - ${ref}: ${value.error}`)
    .join('');
  const error = new Error(
    message ?? `One or more branches were not updated: ${prettyDetails}`,
  );
  error.name = 'GitPushError';
  return Object.assign(error, {
    code: 'GitPushError',
    data: { prettyDetails, result: { ok: false, refs } },
  });
}

describe('Git contracts', () => {
  it('maps port errors to stable pull outcomes', () => {
    expect(asPullError(new GitError('conflict'))).toBe('conflict');
    expect(asPullError(new GitError('auth'))).toBe('auth');
    expect(asPullError(new GitError('network'))).toBe('network');
    expect(asPullError(new Error('CONFLICT (content)'))).toBe('conflict');
    expect(asPullError(new Error('offline'))).toBe('network');
  });

  it('loads in plain Node with a fake Git port', async () => {
    const port = new FakeGitPort();
    expect(port).toBeInstanceOf(GitPort);
    await expect(
      port.listServerRefs('https://example.invalid/repo.git', {
        username: 'fixture',
        password: 'FAKE_TOKEN',
      }),
    ).resolves.toEqual([]);
  });

  it('emits structured diagnostics without supplied secrets', () => {
    const observer = { emit: vi.fn() };
    emitDiagnostic(
      { namespace: 'notes', diagnostics: observer },
      {
        level: 'error',
        scope: 'git.clone',
        message: 'failed with FAKE_TOKEN',
        error: new Error('FAKE_TOKEN'),
        details: {
          hasToken: true,
          token: 'FAKE_TOKEN',
          nested: { password: 'FAKE_TOKEN', safe: 'value' },
        },
      },
      ['FAKE_TOKEN'],
    );

    const entry = observer.emit.mock.calls[0][0];
    expect(entry.namespace).toBe('notes');
    expect(entry.details.hasToken).toBe(true);
    expect(entry.details.token).toBeUndefined();
    expect(entry.details.nested.password).toBeUndefined();
    expect(entry.details.nested.safe).toBe('value');
    expect(JSON.stringify(entry)).not.toContain('FAKE_TOKEN');
  });

  it('maps a structural PushRejectedError to conflict only for not-fast-forward', () => {
    // Neutral top-level messages: only the structural payload can classify these.
    expect(
      asPushError(pushRejectedFixture('not-fast-forward', 'push failed')),
    ).toBe('conflict');
    expect(asPushError(pushRejectedFixture('tag-exists', 'push failed'))).toBe(
      'network',
    );
  });

  it('maps structural GitPushError failed refs to conflict on remote-advance wording', () => {
    // Neutral top-level message: only data.result.refs can classify these.
    expect(
      asPushError(
        gitPushErrorFixture(
          { 'refs/heads/main': { ok: false, error: 'non-fast-forward' } },
          'push failed',
        ),
      ),
    ).toBe('conflict');
    expect(
      asPushError(
        gitPushErrorFixture(
          {
            'refs/heads/main': { ok: false, error: 'fetch first' },
            'refs/heads/other': { ok: true },
          },
          'push failed',
        ),
      ),
    ).toBe('conflict');
    expect(
      asPushError(
        gitPushErrorFixture(
          { 'refs/heads/main': { ok: false, error: 'permission denied' } },
          'push failed',
        ),
      ),
    ).toBe('network');
  });

  it('maps conservative remote-advance message fallbacks to conflict', () => {
    expect(
      asPushError(new Error('! [rejected] main -> main (non-fast-forward)')),
    ).toBe('conflict');
    expect(asPushError(new Error('push rejected: not-fast-forward'))).toBe(
      'conflict',
    );
    expect(
      asPushError(
        new Error(
          'Push rejected because it was not a simple fast-forward. Use "force: true" to override.',
        ),
      ),
    ).toBe('conflict');
    expect(
      asPushError(new Error('! [rejected] main -> main (fetch first)')),
    ).toBe('conflict');
    expect(
      asPushError(
        new Error(
          'Updates were rejected because the remote contains work that you do not have locally.',
        ),
      ),
    ).toBe('conflict');
  });

  it('classifies remote-advance evidence preserved on a GitError and its cause', () => {
    expect(
      asPushError(
        new GitError(
          'internal',
          'Push rejected because it was not a simple fast-forward. Use "force: true" to override.',
        ),
      ),
    ).toBe('conflict');
    expect(
      asPushError(
        new GitError('network', 'push failed', {
          cause: pushRejectedFixture('not-fast-forward', 'push failed'),
        }),
      ),
    ).toBe('conflict');
    expect(
      asPushError(
        new GitError('internal', 'push failed', {
          cause: gitPushErrorFixture(
            {
              'refs/heads/main': { ok: false, error: 'remote contains work' },
            },
            'push failed',
          ),
        }),
      ),
    ).toBe('conflict');
  });

  it('keeps auth explicit and ordinary failures as network for push', () => {
    expect(asPushError(new GitError('auth', '403'))).toBe('auth');
    expect(
      asPushError(
        new GitError('auth', '403', {
          cause: pushRejectedFixture('not-fast-forward'),
        }),
      ),
    ).toBe('auth');
    expect(asPushError(new GitError('network', 'boom'))).toBe('network');
    expect(asPushError(new Error('offline'))).toBe('network');
    expect(asPushError(new Error('DNS lookup failed'))).toBe('network');
    expect(asPushError(pushRejectedFixture('tag-exists'))).toBe('network');
  });
});
