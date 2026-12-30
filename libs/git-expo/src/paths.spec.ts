import { describe, expect, test } from 'vitest';
import { createPaths, decodeUriPath, parentDir } from './paths';

// Pure Node tests for the root-pure path helpers and the parameterized path
// factory. No Expo module is imported or mocked: every input is supplied
// directly to the pure functions.

const DOCUMENT_DIRECTORY = 'file:///data/user/0/com.foo%40bar/files/Documents/';

describe('decodeUriPath', () => {
  test('strips the file:// prefix and decodes percent-encoding', () => {
    expect(decodeUriPath('file:///a/b%20c')).toBe('/a/b c');
    expect(decodeUriPath('file:///data%2Fuser%2F0%2Ffiles%2F')).toBe(
      '/data/user/0/files/',
    );
  });

  test('decodes repeatedly until stable (Expo Go double-encodes %2540)', () => {
    expect(decodeUriPath('file:///a%2520b')).toBe('/a b');
    expect(decodeUriPath('file:///a%25252Fb')).toBe('/a/b');
    expect(decodeUriPath('file:///com.foo%2540bar/')).toBe('/com.foo@bar/');
  });

  test('keeps plain paths as-is and survives invalid escapes', () => {
    expect(decodeUriPath('/a/b c')).toBe('/a/b c');
    expect(decodeUriPath('/a%zz')).toBe('/a%zz');
  });
});

describe('parentDir', () => {
  test('returns the directory part without importing path', () => {
    expect(parentDir('/a/b/c')).toBe('/a/b');
    expect(parentDir('/a/b/')).toBe('/a/b');
    expect(parentDir('/a')).toBe('/');
    expect(parentDir('/')).toBe('/');
    expect(parentDir('relative')).toBe('/');
  });
});

describe('createPaths', () => {
  test('generates repository, Git and worktree paths from caller-supplied identity', () => {
    const paths = createPaths({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
    });
    expect(paths.documentUri).toBe(DOCUMENT_DIRECTORY);
    expect(paths.documentPath).toBe(
      '/data/user/0/com.foo@bar/files/Documents/',
    );
    expect(paths.repoDir).toBe(
      '/data/user/0/com.foo@bar/files/Documents/notes',
    );
    expect(paths.gitDir).toBe(
      '/data/user/0/com.foo@bar/files/Documents/notes/repo.git',
    );
    expect(paths.workDir).toBe(
      '/data/user/0/com.foo@bar/files/Documents/notes/work',
    );
  });

  test('honors custom Git and worktree directory names', () => {
    const paths = createPaths({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
      gitDirName: 'bare.git',
      workDirName: 'checkout',
    });
    expect(paths.gitDir).toBe(
      '/data/user/0/com.foo@bar/files/Documents/notes/bare.git',
    );
    expect(paths.workDir).toBe(
      '/data/user/0/com.foo@bar/files/Documents/notes/checkout',
    );
  });

  test('uses a custom repository name other than any hardcoded application name', () => {
    const paths = createPaths({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'another-app',
    });
    expect(paths.repoDir).toContain('another-app');
    expect(paths.repoDir).not.toContain('inku-kami');
  });

  describe('resolvePath', () => {
    const paths = createPaths({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
    });

    test('passes absolute paths through, stripping trailing slashes and /.', () => {
      expect(paths.resolvePath('/a/b')).toBe('/a/b');
      expect(paths.resolvePath('/a/b/')).toBe('/a/b');
      expect(paths.resolvePath('/a/b/.')).toBe('/a/b');
      expect(paths.resolvePath('/')).toBe('/');
    });

    test('resolves workdir-relative paths against the generated worktree', () => {
      expect(paths.resolvePath('.')).toBe(paths.workDir);
      expect(paths.resolvePath('config.json')).toBe(
        `${paths.workDir}/config.json`,
      );
      expect(paths.resolvePath('sub/dir/file')).toBe(
        `${paths.workDir}/sub/dir/file`,
      );
    });
  });

  describe('toUri', () => {
    const paths = createPaths({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
    });

    test('passes existing file:// URIs through unchanged', () => {
      expect(paths.toUri('file:///already/a%20uri')).toBe(
        'file:///already/a%20uri',
      );
    });

    test('maps a decoded path under the document path back onto the encoded document URI', () => {
      expect(paths.toUri(`${paths.documentPath}notes/work`)).toBe(
        `${paths.documentUri}notes/work`,
      );
      // The bare document path (no trailing slash) round-trips through
      // segment encoding to the same encoded URI.
      expect(paths.toUri(paths.documentPath.slice(0, -1))).toBe(
        paths.documentUri.slice(0, -1),
      );
    });

    test('percent-encodes other paths segment by segment', () => {
      expect(paths.toUri('/tmp/a b/c@d')).toBe('file:///tmp/a%20b/c%40d');
      expect(paths.toUri('/plain/path')).toBe('file:///plain/path');
    });
  });

  describe('empty or undefined documentDirectory', () => {
    test('undefined documentDirectory falls back without any module reset', () => {
      const paths = createPaths({
        documentDirectory: undefined,
        repoDirName: 'notes',
      });
      expect(paths.documentUri).toBe('');
      expect(paths.documentPath).toBe('');
      expect(paths.repoDir).toBe('notes');
      expect(paths.workDir).toBe('notes/work');
      expect(paths.toUri('/a b')).toBe('file:///a%20b');
      expect(paths.resolvePath('x')).toBe(`${paths.workDir}/x`);
    });

    test('empty documentDirectory behaves the same way', () => {
      const paths = createPaths({
        documentDirectory: '',
        repoDirName: 'notes',
      });
      expect(paths.documentUri).toBe('');
      expect(paths.documentPath).toBe('');
      expect(paths.toUri('/a b')).toBe('file:///a%20b');
      expect(paths.resolvePath('.')).toBe(paths.workDir);
    });

    test('null documentDirectory behaves the same way', () => {
      const paths = createPaths({
        documentDirectory: null,
        repoDirName: 'notes',
      });
      expect(paths.documentUri).toBe('');
      expect(paths.documentPath).toBe('');
    });
  });

  test('a double-encoded document directory decodes and re-encodes consistently', () => {
    // Expo Go can hand out a double-encoded documentDirectory (%2540 for @).
    const doubleEncoded =
      'file:///data/user/0/com.foo%2540bar/files/Documents/';
    const paths = createPaths({
      documentDirectory: doubleEncoded,
      repoDirName: 'notes',
    });
    expect(paths.documentPath).toBe(
      '/data/user/0/com.foo@bar/files/Documents/',
    );
    expect(paths.toUri(`${paths.documentPath}notes/work`)).toBe(
      `${doubleEncoded}notes/work`,
    );
  });
});

describe('URI regression coverage', () => {
  test('encodes decoded suffix segments while preserving the Expo document prefix', () => {
    const paths = createPaths({
      documentDirectory: DOCUMENT_DIRECTORY,
      repoDirName: 'notes',
    });
    expect(paths.toUri(`${paths.workDir}/a b@c%ü`)).toBe(
      `${DOCUMENT_DIRECTORY}notes/work/a%20b%40c%25%C3%BC`,
    );
  });

  test('encodes suffixes after a double-encoded document prefix', () => {
    const doubleEncoded =
      'file:///data/user/0/com.foo%2540bar/files/Documents/';
    const paths = createPaths({
      documentDirectory: doubleEncoded,
      repoDirName: 'notes',
    });
    expect(paths.toUri(`${paths.workDir}/a b@c`)).toBe(
      `${doubleEncoded}notes/work/a%20b%40c`,
    );
  });

  test('uses an absolute file URI path for relative empty-directory fallbacks', () => {
    for (const documentDirectory of [undefined, null, '']) {
      const paths = createPaths({ documentDirectory, repoDirName: 'notes' });
      expect(paths.toUri(paths.resolvePath('x'))).toBe('file:///notes/work/x');
      expect(paths.toUri('notes/work/a b')).toBe('file:///notes/work/a%20b');
    }
  });
});
