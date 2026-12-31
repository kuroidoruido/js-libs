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

  it('matches standard form urlencoded and lowercase forms', () => {
    const expanded = expandDiagnosticSecrets([
      'a~b',
      "a!b'c(d)e",
      'a ~b',
      'päss🔐',
      'A\ud800B',
    ]);

    expect(expanded).toEqual(
      expect.arrayContaining([
        'a%7Eb',
        'a%7eb',
        'a%21b%27c%28d%29e',
        'a+%7Eb',
        'a+%7eb',
        'a+~b',
        'p%C3%A4ss%F0%9F%94%90',
        'p%c3%a4ss%f0%9f%94%90',
        'A%EF%BF%BDB',
        'A%ef%bf%bdB',
      ]),
    );
  });

  it('covers lowercase URI and lowercase legacy forms', () => {
    const expanded = expandDiagnosticSecrets(['a/ü', '~ü ', 'päss/word']);

    expect(expanded).toEqual(
      expect.arrayContaining([
        // lowercase encodeURI, where encodeURI keeps reserved characters raw
        'a/%c3%bc',
        'p%c3%a4ss/word',
        // lowercase legacy component form (%20 as +, then lowercase percents)
        '~%c3%bc+',
      ]),
    );
  });

  it('covers lowercase canonical, legacy URI and double standard forms', () => {
    const expanded = expandDiagnosticSecrets([
      'ab%CDef',
      'a/b c',
      'ü/x y',
      '~',
      'a b',
    ]);

    expect(expanded).toEqual(
      expect.arrayContaining([
        // Lowercase percent triplets of the canonical value itself.
        'ab%cdef',
        // Legacy space handling applied to the URI form, and its lowercase.
        'a/b+c',
        '%c3%bc/x+y',
        // Double standard form and its lowercase-percent variant. For a
        // secret with a space the double form contains %2B, so lowercasing
        // is NOT a no-op and the variant must be covered.
        '%257E',
        'a%2Bb',
        'a%2bb',
      ]),
    );
  });

  it('excludes inner-lowercase and mixed-case double variants', () => {
    const expanded = expandDiagnosticSecrets(['~', 'ab%CDef', 'a/b c']);
    // Inner-lowercase of a double form whose only lettered triplet is %25
    // stays uncovered, while the lowercase-percent variant of the double
    // standard form itself is covered.
    expect(expanded).toContain('%257E');
    expect(expanded).not.toContain('%257e');
    expect(expanded).toContain('ab%cdef');
    expect(expanded).not.toContain('ab%Cdef');
    // Mixed-case double variant: only the inner triplet is lowercased.
    expect(expanded).toContain('a%252Fb%2bc');
    expect(expanded).not.toContain('a%252fb%2Bc');
  });

  it('excludes mixed-percent-case and double encodeURI forms', () => {
    const unicode = expandDiagnosticSecrets(['/ü ']);
    expect(unicode).toContain('%2F%C3%BC+');
    expect(unicode).toContain('%2f%c3%bc+');
    expect(unicode).not.toContain('%2f%C3%BC+');
    expect(unicode).not.toContain('/%25C3%25BC%2520');
    expect(unicode).toContain('%252F%25C3%25BC%2520');

    const reserved = expandDiagnosticSecrets(['/%']);
    expect(reserved).not.toContain('/%2525');
    expect(reserved).toContain('%252F%2525');
  });
});
