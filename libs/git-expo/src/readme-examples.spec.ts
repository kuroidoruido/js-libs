import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
// Root entry point examples — pure, bare Node, no Expo import.
import {
  createPaths,
  decodeUriPath,
  parentDir,
  toFsError,
  toStats,
} from './index';
// /fs entry point example — runs against an injected fake LegacyFS.
import { createExpoFsClient, type LegacyFileSystem } from './fs';

// These tests execute the README examples verbatim to prove they run under
// bare Node from the public entry points, with no Expo module mock and no
// hardcoded application name.

describe('README root example (pure helpers and path factory)', () => {
  test('runs under bare Node from the root entry point', () => {
    const paths = createPaths({
      documentDirectory:
        'file:///data/user/0/com.example%40app/files/Documents/',
      repoDirName: 'notes',
    });

    expect(paths.workDir).toBe(
      '/data/user/0/com.example@app/files/Documents/notes/work',
    );
    expect(paths.gitDir).toBe(
      '/data/user/0/com.example@app/files/Documents/notes/repo.git',
    );
    expect(decodeUriPath('file:///a%2520b')).toBe('/a b');
    expect(parentDir('/a/b/c')).toBe('/a/b');
    expect(paths.resolvePath('config.json')).toBe(
      `${paths.workDir}/config.json`,
    );
    expect(paths.resolvePath('.')).toBe(paths.workDir);
    expect(paths.toUri(`${paths.workDir}/config.json`)).toBe(
      'file:///data/user/0/com.example%40app/files/Documents/notes/work/config.json',
    );

    const missing = toFsError(new Error('FileNotFoundException: nope'), '/x');
    expect((missing as { code?: string }).code).toBe('ENOENT');

    const stats = toStats({
      exists: true,
      isDirectory: false,
      size: 10,
      modificationTime: 1_700_000_000,
    });
    expect(stats.mode).toBe(0o100644);
    expect(stats.mtimeMs).toBe(1_700_000_000_000);
  });

  test('the root entry point sources contain no static Expo import and no hardcoded application name', () => {
    // Guard against regression: the pure root must stay Expo-free and must not
    // embed an application identity. The definitive proof is the built-entry
    // inspection in the package gate; this scans the root sources directly.
    // Only real import/require statements are matched, never doc comments.
    const moduleRef =
      /^\s*(?:import|export)\b[^;]*?\bfrom\s+['"][^'"]*(?:expo-file-system|react-native|expo\/)|\bimport\(\s*['"][^'"]*(?:expo-file-system|react-native)|\brequire\(\s*['"][^'"]*(?:expo-file-system|react-native)/;
    for (const file of ['index.ts', 'paths.ts', 'fs-helpers.ts']) {
      const source = readFileSync(
        new URL(`./${file}`, import.meta.url),
        'utf8',
      );
      const offenders = source
        .split('\n')
        .filter((line) => moduleRef.test(line));
      expect(offenders, `${file} must not import Expo or React Native`).toEqual(
        [],
      );
      expect(
        source,
        `${file} must not hardcode an application name`,
      ).not.toContain('inku-kami');
    }
  });
});

describe('README /fs example (injectable client with a fake LegacyFS)', () => {
  test('runs against an injected in-memory fake without any Expo module mock', async () => {
    // A minimal in-memory fake of the Expo legacy API, keyed by file:// URI.
    const files = new Map<string, string>();
    const fake: LegacyFileSystem = {
      async readAsStringAsync(uri) {
        const value = files.get(uri);
        if (value === undefined)
          throw new Error('FileNotFoundException: missing');
        return value;
      },
      async writeAsStringAsync(uri, contents) {
        files.set(uri, contents);
      },
      async makeDirectoryAsync() {},
      async deleteAsync(uri) {
        files.delete(uri);
      },
      async readDirectoryAsync() {
        return [...files.keys()];
      },
      async moveAsync({ from, to }) {
        const value = files.get(from);
        if (value !== undefined) {
          files.set(to, value);
          files.delete(from);
        }
      },
      async getInfoAsync(uri) {
        const value = files.get(uri);
        return value === undefined
          ? { exists: false }
          : {
              exists: true,
              isDirectory: false,
              size: value.length,
              modificationTime: 0,
            };
      },
    };

    const paths = createPaths({
      documentDirectory: 'file:///docs/',
      repoDirName: 'notes',
    });
    const client = await createExpoFsClient({
      paths,
      legacyFs: fake,
      namespace: 'example',
    });

    await client.promises.writeFile('hello.md', '# Hi');
    await expect(
      client.promises.readFile('hello.md', { encoding: 'utf8' }),
    ).resolves.toBe('# Hi');
    const stats = await client.promises.stat('hello.md');
    expect((stats as { isFile(): boolean }).isFile()).toBe(true);
  });

  test('the /fs source contains no application logger and no Expo singleton', () => {
    const source = readFileSync(new URL('./fs.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/domain\/logger|logError|console\.(log|error)/);
    // The Expo module is referenced only through a lazy dynamic import default,
    // never a static top-level import or an exported singleton client.
    expect(source).not.toMatch(/^import .*expo-file-system/m);
    expect(source).not.toMatch(/export const \w*[Cc]lient\b/);
  });
});
