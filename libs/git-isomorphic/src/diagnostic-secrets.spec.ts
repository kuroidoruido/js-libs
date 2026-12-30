import { Buffer } from 'buffer';
import { expandDiagnosticSecrets as coreExpandDiagnosticSecrets } from '@anthonypena/git-core';
import { describe, expect, test } from 'vitest';
import { DiagnosticHeadRedactor } from './diagnostic-secrets';
import { expandDiagnosticSecrets } from './index';

describe('expandDiagnosticSecrets', () => {
  test('re-exports the implementation owned by git-core', () => {
    expect(expandDiagnosticSecrets).toBe(coreExpandDiagnosticSecrets);
  });

  test('includes canonical, URI-encoded, double-encoded and latin1 forms', () => {
    const secret = 'a@b +%ü';
    const component = encodeURIComponent(secret);
    const expanded = expandDiagnosticSecrets([secret]);
    expect(expanded).toEqual(
      expect.arrayContaining([
        secret,
        component,
        encodeURI(secret),
        component.replace(/%20/g, '+'),
        encodeURIComponent(component),
        Buffer.from(secret, 'utf8').toString('latin1'),
      ]),
    );
  });

  test('retains canonical secrets when Unicode encoding fails', () => {
    const secret = '\ud800';
    expect(expandDiagnosticSecrets([secret])).toContain(secret);
  });
});

describe('DiagnosticHeadRedactor', () => {
  test('redacts a token crossing the preview cap before truncating', () => {
    const token = '0123456789ABCDEF';
    const redactor = new DiagnosticHeadRedactor(
      expandDiagnosticSecrets([token]),
      120,
    );
    redactor.push('x'.repeat(110) + token.slice(0, 5));
    redactor.push(token.slice(5) + 'tail');
    redactor.finish();
    expect(redactor.value()).toBe('x'.repeat(110) + '[redacted]');
  });

  test('redacts a split UTF-8 credential in the latin1 byte stream', () => {
    const secret = 'päss🔐';
    const bytes = Buffer.from(`abc ${secret} tail`, 'utf8').toString('latin1');
    const redactor = new DiagnosticHeadRedactor(
      expandDiagnosticSecrets([secret]),
      120,
    );
    redactor.push(bytes.slice(0, 5));
    redactor.push(bytes.slice(5));
    redactor.finish();
    expect(redactor.value()).toBe('abc [redacted] tail');
  });

  test('handles repeated secrets without leaking a boundary fragment', () => {
    const token = 'LONG_SECRET_123456789';
    const redactor = new DiagnosticHeadRedactor(
      expandDiagnosticSecrets([token]),
      120,
    );
    const body = Array.from({ length: 20 }, () => token).join('|');
    for (let offset = 0; offset < body.length; offset += 7) {
      redactor.push(body.slice(offset, offset + 7));
    }
    redactor.finish();
    expect(redactor.value().length).toBeLessThanOrEqual(120);
    expect(redactor.value()).toContain('[redacted]');
    expect(redactor.value()).not.toContain(token);
    expect(redactor.value()).not.toContain(token.slice(0, 5));
  });

  test('preserves the historical cap when no secrets are supplied', () => {
    const redactor = new DiagnosticHeadRedactor([], 120);
    redactor.push('a'.repeat(130));
    redactor.finish();
    expect(redactor.value()).toBe('a'.repeat(120));
  });
});
