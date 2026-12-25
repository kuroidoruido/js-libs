import { describe, expect, it, vi } from 'vitest';
import { GitPort } from './contracts';
import { emitDiagnostic } from './diagnostics';
import { asPullError, GitError } from './errors';
import { FakeGitPort } from './testing/fake-git-port';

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
});
