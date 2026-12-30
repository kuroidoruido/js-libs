import { describe, expect, test } from 'vitest';
import { toFsError, toStats } from './fs-helpers';

// Pure Node tests for the root-pure filesystem-error and stats helpers.
// No Expo module is imported or mocked.

describe('toFsError', () => {
  test('maps a missing-file error reported by code to ENOENT', () => {
    const byCode = toFsError(
      Object.assign(new Error('missing'), { code: 'ENOENT' }),
      '/tmp/missing',
    );
    expect(byCode).toMatchObject({
      code: 'ENOENT',
      message: "ENOENT: no such file or directory, '/tmp/missing'",
    });
  });

  test('maps missing-file message variants to ENOENT', () => {
    expect(
      toFsError(new Error('FileNotFoundException: missing fixture'), '/a'),
    ).toMatchObject({
      code: 'ENOENT',
    });
    expect(
      toFsError(new Error('No such file or directory'), '/tmp/other'),
    ).toMatchObject({
      code: 'ENOENT',
    });
    expect(toFsError(new Error('ENOENT: no such file'), '/b')).toMatchObject({
      code: 'ENOENT',
    });
  });

  test('the ENOENT message names the resolved path', () => {
    const err = toFsError(
      new Error('FileNotFoundException'),
      '/resolved/path.md',
    );
    expect(err.message).toContain('/resolved/path.md');
  });

  test('passes unrelated errors through unchanged (same reference)', () => {
    const failure = new Error('permission denied');
    expect(toFsError(failure, '/tmp/private')).toBe(failure);
    const coded = Object.assign(new Error('boom'), { code: 'EACCES' });
    expect(toFsError(coded, '/tmp/x')).toBe(coded);
  });
});

describe('toStats', () => {
  test('converts file info into the Node-style stats contract', () => {
    const stats = toStats({
      exists: true,
      isDirectory: false,
      size: 123,
      modificationTime: 1_700_000_000,
    });
    expect(stats.isFile()).toBe(true);
    expect(stats.isDirectory()).toBe(false);
    expect(stats.isSymbolicLink()).toBe(false);
    expect(stats.size).toBe(123);
    expect(stats.mode).toBe(0o100644);
    expect(stats.mtimeMs).toBe(1_700_000_000_000);
    expect(stats.mtime.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(stats.atimeMs).toBe(stats.mtimeMs);
    expect(stats.ctimeMs).toBe(stats.mtimeMs);
    expect(stats.birthtimeMs).toBe(stats.mtimeMs);
  });

  test('converts directory info with the directory mode and size default', () => {
    const stats = toStats({ exists: true, isDirectory: true });
    expect(stats.isFile()).toBe(false);
    expect(stats.isDirectory()).toBe(true);
    expect(stats.size).toBe(0);
    expect(stats.mode).toBe(0o40755);
    expect(stats.mtimeMs).toBe(0);
  });

  test('defaults a missing modification time to the epoch and size to 0', () => {
    const stats = toStats({ exists: true, isDirectory: false });
    expect(stats.mtimeMs).toBe(0);
    expect(stats.size).toBe(0);
    expect(stats.mtime.getTime()).toBe(0);
  });
});

describe('native filesystem error shapes', () => {
  test.each([
    "Uri 'file:///x' doesn't exist or isn't a directory",
    "File 'file:///x' could not be deleted because it could not be found",
    "File 'file:///x' does not exist",
    "Directory 'file:///x' does not exist",
  ])('maps native missing-path wording to ENOENT: %s', (message) => {
    expect(toFsError(new Error(message), '/x')).toMatchObject({
      code: 'ENOENT',
    });
  });

  test.each([null, undefined])(
    'normalizes a nullish rejection instead of causing a secondary TypeError: %s',
    (value) => {
      expect(toFsError(value, '/x')).toBeInstanceOf(Error);
    },
  );
});
