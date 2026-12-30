import { describe, expect, it } from 'vitest';
import { expandDiagnosticSecrets } from './index';

describe('expandDiagnosticSecrets', () => {
  it('includes canonical, URI, double-URI, form, lowercase and latin1 forms', () => {
    const secret = 'a@b +%ü';
    const expanded = expandDiagnosticSecrets([secret]);

    expect(expanded).toEqual(
      expect.arrayContaining([
        secret,
        'a%40b%20%2B%25%C3%BC',
        'a@b%20+%25%C3%BC',
        'a%40b+%2B%25%C3%BC',
        'a%40b%20%2b%25%c3%bc',
        'a%2540b%2520%252B%2525%25C3%25BC',
        'a@b +%\u00c3\u00bc',
      ]),
    );
  });

  it('filters empty values, deduplicates forms and sorts longest first', () => {
    const expanded = expandDiagnosticSecrets([
      '',
      'token',
      'token-long',
      'token',
    ]);

    expect(expanded).not.toContain('');
    expect(new Set(expanded).size).toBe(expanded.length);
    expect(expanded.indexOf('token-long')).toBeLessThan(
      expanded.indexOf('token'),
    );
  });

  it('matches the UTF-8 latin1 representation of supplementary Unicode', () => {
    expect(expandDiagnosticSecrets(['päss🔐'])).toContain(
      'p\u00c3\u00a4ss\u00f0\u009f\u0094\u0090',
    );
  });

  it('retains canonical malformed Unicode and uses replacement UTF-8 bytes', () => {
    const secret = 'A\ud800B';
    let expanded: readonly string[] = [];

    expect(() => {
      expanded = expandDiagnosticSecrets([secret]);
    }).not.toThrow();
    expect(expanded).toContain(secret);
    expect(expanded).toContain('A\u00ef\u00bf\u00bdB');
  });
});
