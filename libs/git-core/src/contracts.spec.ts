import { describe, expect, it, vi } from 'vitest';
import { GitPort } from './contracts';
import { expandDiagnosticSecrets } from './diagnostic-secrets';
import { emitDiagnostic, redactDiagnosticText } from './diagnostics';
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

  it('expands raw secrets through recursive diagnostic sanitization', () => {
    const username = 'user@example +ü';
    const password = 'päss🔐';
    const forms = expandDiagnosticSecrets([username, password]);
    const observer = { emit: vi.fn() };
    const error = Object.assign(new Error(forms.join('|')), {
      code: encodeURIComponent(password),
    });
    error.name = `failed ${username}`;

    emitDiagnostic(
      { namespace: 'notes', diagnostics: observer },
      {
        level: 'error',
        scope: 'git.clone',
        message: forms.join('|'),
        error,
        details: {
          hasToken: true,
          repoUsername: username,
          nested: forms.map((value) => ({ value })),
        },
      },
      [username, password],
    );

    const entry = observer.emit.mock.calls[0][0];
    const cleanError = entry.error as {
      name: string;
      message: string;
      code: string;
    };
    for (const form of forms) {
      expect(entry.message).not.toContain(form);
      expect(cleanError.message).not.toContain(form);
    }
    expect(cleanError.name).toBe('failed [redacted]');
    expect(cleanError.code).toBe('[redacted]');
    expect(entry.details.repoUsername).toBe('[redacted]');
    expect(entry.details.hasToken).toBe(true);
    expect(entry.details.nested).toEqual(
      forms.map(() => ({ value: '[redacted]' })),
    );
  });

  it('redacts free-text scope and namespace without changing fixed schema metadata', () => {
    const observer = { emit: vi.fn() };
    emitDiagnostic(
      { namespace: 'clone', diagnostics: observer },
      {
        level: 'info',
        scope: 'git.clone',
        message: 'ok',
        details: { value: 'ok', hasToken: true },
      },
      ['clone'],
    );

    const entry = observer.emit.mock.calls[0][0];
    expect(entry.level).toBe('info');
    expect(entry.scope).toBe('git.[redacted]');
    expect(entry.namespace).toBe('[redacted]');
    expect(entry.message).toBe('ok');
    expect(entry.details).toEqual({ value: 'ok', hasToken: true });
    expect(
      JSON.stringify({
        scope: entry.scope,
        namespace: entry.namespace,
        message: entry.message,
        details: entry.details,
      }),
    ).not.toContain('clone');
  });

  it('uses empty fallback for free-text metadata collisions', () => {
    const observer = { emit: vi.fn() };
    emitDiagnostic(
      { namespace: 'acted', diagnostics: observer },
      {
        level: 'info',
        scope: 'git.clone',
        message: 'ok',
        details: { value: 'ok' },
      },
      ['clone', 'acted'],
    );

    const entry = observer.emit.mock.calls[0][0];
    expect(entry.level).toBe('info');
    expect(entry.scope).toBe('git.');
    expect(entry.namespace).toBe('');
    expect(entry.details).toEqual({ value: 'ok' });
  });

  it('redacts malformed Unicode without throwing or over-redaction', () => {
    const secret = 'A\ud800B';
    const observer = { emit: vi.fn() };

    expect(() =>
      emitDiagnostic(
        { namespace: 'notes', diagnostics: observer },
        {
          level: 'error',
          scope: 'git.clone',
          message: `${secret} safe`,
          details: { value: secret, safe: 'safe' },
        },
        ['', secret],
      ),
    ).not.toThrow();

    const entry = observer.emit.mock.calls[0][0];
    expect(entry.message).toBe('[redacted] safe');
    expect(entry.details).toEqual({ value: '[redacted]', safe: 'safe' });
  });

  it('redacts bigint details after string conversion', () => {
    const secrets = ['12345', 'päss/word'];
    const forms = expandDiagnosticSecrets(secrets);
    const observer = { emit: vi.fn() };

    emitDiagnostic(
      { namespace: 'notes', diagnostics: observer },
      {
        level: 'error',
        scope: 'git.clone',
        message: 'count',
        details: { count: 12345n, ratio: 12345, label: 'päss/word' },
      },
      secrets,
    );

    const entry = observer.emit.mock.calls[0][0];
    // Bigint is stringified, so it must go through the same redaction as any
    // other string. Plain numbers keep their type and are not credential
    // vectors: credentials are caller-supplied strings.
    expect(entry.details.count).toBe('[redacted]');
    expect(entry.details.ratio).toBe(12345);
    expect(entry.details.label).toBe('[redacted]');
    for (const form of forms) {
      expect(String(entry.details.count)).not.toContain(form);
      expect(String(entry.details.label)).not.toContain(form);
    }
  });

  it('redacts raw caller text with the collision-safe exported helper', () => {
    const secrets = ['red', 'acted', 'päss/word'];
    const forms = expandDiagnosticSecrets(secrets);

    // Sequential split/join replacement is unsafe here: it leaves both
    // credentials visible. The exported helper must not.
    const url = 'https://red:acted@example.invalid/repo.git';
    const sanitized = redactDiagnosticText(url, secrets);
    expect(sanitized).toBe('https://:@example.invalid/repo.git');

    const encoded = redactDiagnosticText(
      'fatal https://user:p%c3%a4ss/word@example.invalid/repo.git',
      secrets,
    );
    for (const form of forms) {
      expect(sanitized).not.toContain(form);
      expect(encoded).not.toContain(form);
    }
  });

  it('keeps caller text unchanged without secrets and survives malformed Unicode', () => {
    expect(redactDiagnosticText('plain text', [])).toBe('plain text');
    expect(redactDiagnosticText('plain text', [''])).toBe('plain text');

    const secret = 'A\ud800B';
    const sanitized = redactDiagnosticText(`token=${secret}`, [secret]);
    expect(sanitized).not.toContain(secret);
    expect(() =>
      redactDiagnosticText('token=%EF%BF%BDB', [secret]),
    ).not.toThrow();
  });

  it('uses empty fallback when markers would expose red and acted', () => {
    const secrets = ['red', 'acted'];
    const forms = expandDiagnosticSecrets(secrets);
    const url = 'https://red:acted@example.invalid/repo.git';
    const observer = { emit: vi.fn() };

    emitDiagnostic(
      { namespace: 'notes', diagnostics: observer },
      {
        level: 'error',
        scope: 'git.clone',
        message: url,
        details: { repoUsername: 'red', url },
      },
      secrets,
    );

    const entry = observer.emit.mock.calls[0][0];
    expect(entry.message).toBe('https://:@example.invalid/repo.git');
    expect(entry.details).toEqual({
      repoUsername: '',
      url: 'https://:@example.invalid/repo.git',
    });
    for (const form of forms) {
      expect(entry.message).not.toContain(form);
      expect(entry.details.repoUsername).not.toContain(form);
      expect(entry.details.url).not.toContain(form);
    }
  });

  it('uses empty fallback for single-character secrets and circular markers', () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    const observer = { emit: vi.fn() };

    emitDiagnostic(
      { namespace: 'notes', diagnostics: observer },
      {
        level: 'error',
        scope: 'git.clone',
        message: 'a',
        details: { value: 'a', nested: circular },
      },
      ['a'],
    );

    const entry = observer.emit.mock.calls[0][0];
    const nested = entry.details.nested as { self: string };
    expect(entry.message).toBe('');
    expect(entry.details.value).toBe('');
    expect(nested.self).not.toContain('a');
    expect(nested.self).not.toBe('[circular]');
  });

  it('uses empty fallback when a marker recombines a supplied form', () => {
    const observer = { emit: vi.fn() };

    emitDiagnostic(
      { namespace: 'notes', diagnostics: observer },
      {
        level: 'error',
        scope: 'git.clone',
        message: 'LONG_SECRETX',
        details: { value: 'LONG_SECRETX' },
      },
      ['LONG_SECRET', ']X'],
    );

    const entry = observer.emit.mock.calls[0][0];
    expect(entry.message).toBe('X');
    expect(entry.details.value).toBe('X');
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
