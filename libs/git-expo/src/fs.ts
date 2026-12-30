/**
 * `@anthonypena/git-expo/fs` — the injectable Expo legacy filesystem client.
 *
 * The factory accepts the pure path closures, an optional LegacyFS-compatible
 * API and a diagnostic namespace/observer, and returns a promises-style
 * client rather than a singleton. The Expo module is only loaded lazily when
 * no `legacyFs` is injected, so this module stays importable under bare Node
 * and every test can inject a fake without module mocks.
 */
import { Buffer } from 'buffer';
import { emitDiagnostic, type DiagnosticOptions } from '@anthonypena/git-core';
import { expandDiagnosticSecrets } from '@anthonypena/git-isomorphic';
import { parentDir, type ExpoPaths } from './paths';
import {
  toFsError,
  toStats,
  type ExpoFileInfo,
  type FsStats,
} from './fs-helpers';

/**
 * Structural subset of `expo-file-system/legacy` the client relies on. The
 * real Expo module satisfies this interface structurally; tests inject fakes.
 * Encoding options use the raw `'utf8'`/`'base64'` strings (the values of
 * Expo's `EncodingType` enum).
 */
export interface LegacyFileSystem {
  readAsStringAsync(
    fileUri: string,
    options?: { encoding?: string },
  ): Promise<string>;
  writeAsStringAsync(
    fileUri: string,
    contents: string,
    options?: { encoding?: string },
  ): Promise<void>;
  makeDirectoryAsync(
    fileUri: string,
    options?: { intermediates?: boolean },
  ): Promise<void>;
  deleteAsync(
    fileUri: string,
    options?: { idempotent?: boolean },
  ): Promise<void>;
  readDirectoryAsync(fileUri: string): Promise<string[]>;
  moveAsync(options: { from: string; to: string }): Promise<void>;
  getInfoAsync(fileUri: string): Promise<ExpoFileInfo>;
}

export interface ExpoFsClientOptions extends DiagnosticOptions {
  /** The pure path closures from `createPaths`. */
  readonly paths: Pick<ExpoPaths, 'resolvePath' | 'toUri'>;
  /**
   * The LegacyFS-compatible API. Defaults to `expo-file-system/legacy`,
   * loaded lazily only when this is omitted (so plain Node never loads Expo
   * when a fake is injected).
   */
  readonly legacyFs?: LegacyFileSystem;
  /**
   * @internal Test seam: an optional OVERRIDE for the built-in Expo default
   * LegacyFS loader (`defaultLegacyFsLoader`), so tests can verify the lazy
   * default without loading the real Expo module under bare Node. The built-in
   * default loads `expo-file-system/legacy` lazily only when `legacyFs` is
   * omitted; this seam merely substitutes that loader and is not itself the
   * default.
   */
  readonly defaults?: ExpoFsClientDefaults;
}

/**
 * @internal Optional override for the built-in default LegacyFS loader (see
 * {@link ExpoFsClientOptions.defaults}); not itself the default.
 */
export interface ExpoFsClientDefaults {
  readonly loadLegacyFs: () => Promise<LegacyFileSystem>;
}

/**
 * Options carrying a **required** LegacyFS. This is the synchronous overload:
 * when `legacyFs` is supplied the factory returns an `ExpoFsClient` directly.
 */
export type ExpoFsClientOptionsWithLegacyFs = ExpoFsClientOptions & {
  readonly legacyFs: LegacyFileSystem;
};

/** Options statically known to omit LegacyFS: the asynchronous overload. */
export type ExpoFsClientOptionsWithoutLegacyFs = ExpoFsClientOptions & {
  readonly legacyFs?: undefined;
};

/**
 * @internal The built-in Expo default LegacyFS loader, loaded lazily.
 * Overridable through the @internal `defaults.loadLegacyFs` test seam.
 */
const defaultLegacyFsLoader = (): Promise<LegacyFileSystem> =>
  import('expo-file-system/legacy');

/** One promises-style filesystem operation, as probed by isomorphic-git. */
export type ExpoFsFunction = (...args: unknown[]) => Promise<unknown>;

/**
 * The promises-style filesystem client. Operation parameters are `unknown[]`
 * on purpose: isomorphic-git probes capabilities with odd call shapes, and
 * callers (and tests) must be able to issue invalid-argument probes that the
 * client rejects cleanly. The client is structurally assignable to
 * `@anthonypena/git-isomorphic`'s `GitFsClient` without any `as never` cast.
 */
export interface ExpoFsPromises {
  readFile(...args: unknown[]): Promise<unknown>;
  writeFile(...args: unknown[]): Promise<unknown>;
  mkdir(...args: unknown[]): Promise<unknown>;
  readdir(...args: unknown[]): Promise<unknown>;
  rmdir(...args: unknown[]): Promise<unknown>;
  unlink(...args: unknown[]): Promise<unknown>;
  rename(...args: unknown[]): Promise<unknown>;
  stat(...args: unknown[]): Promise<unknown>;
  lstat(...args: unknown[]): Promise<unknown>;
  readlink(...args: unknown[]): Promise<unknown>;
  symlink(...args: unknown[]): Promise<unknown>;
}

export interface ExpoFsClient {
  readonly promises: ExpoFsPromises;
  /**
   * Return a lightweight client sharing the same LegacyFS and paths, with
   * operation-scoped values redacted from diagnostics. The base client keeps
   * no credential values; the composed Git port uses this seam per call.
   */
  readonly withDiagnosticSecrets: (secrets: readonly string[]) => ExpoFsClient;
}

/** Read the `encoding` option out of an unknown probe argument, if present. */
function readEncoding(options: unknown): string | undefined {
  // Node's fs accepts readFile(path, 'utf8') as well as an options object.
  if (typeof options === 'string') return options;
  if (typeof options !== 'object' || options === null) return undefined;
  if (!('encoding' in options)) return undefined;
  const { encoding } = options;
  return typeof encoding === 'string' ? encoding : undefined;
}

async function isExistingDirectory(
  legacyFs: LegacyFileSystem,
  uri: string,
): Promise<boolean> {
  try {
    const info = await legacyFs.getInfoAsync(uri);
    return info.exists && info.isDirectory === true;
  } catch {
    return false;
  }
}

/**
 * Create a directory, tolerating rejection only when the target is verified to
 * be an existing directory. Expo's native mkdir error wording also covers
 * permission, quota and I/O failures, so message matching is not sufficient.
 * @internal Shared with the composed sandbox reset.
 */
export async function ensureExpoDirectory(
  legacyFs: LegacyFileSystem,
  uri: string,
): Promise<void> {
  try {
    await legacyFs.makeDirectoryAsync(uri, { intermediates: true });
  } catch (err) {
    if (await isExistingDirectory(legacyFs, uri)) return;
    throw err;
  }
}

/** Delete idempotently, including a native missing-path rejection. @internal */
export async function deleteExpoIdempotent(
  legacyFs: LegacyFileSystem,
  uri: string,
  path: string,
): Promise<void> {
  try {
    await legacyFs.deleteAsync(uri, { idempotent: true });
  } catch (err) {
    const mapped = toFsError(err, path);
    if ((mapped as { code?: unknown } | null)?.code === 'ENOENT') return;
    throw mapped;
  }
}

/**
 * Shared synchronous builder: create the promises-style Expo filesystem client
 * over the supplied path closures and an already-resolved LegacyFS API.
 *
 * UTF-8 versus base64 reads/writes use an explicit `Buffer` import and accept
 * Node's string encoding form. Parents are created before writes and renames;
 * only already-existing parents are tolerated. LegacyFS rejections are mapped
 * through `toFsError`, deletion is idempotent, and stat/lstat mapping and
 * unsupported readlink/symlink behavior are preserved. A single operation
 * wrapper emits one structured `git.fs` diagnostic through `@anthonypena/git-core`
 * for unexpected failures and stays silent for expected `ENOENT` and
 * `ERR_INVALID_ARG_TYPE` probes.
 */
function buildExpoFsClient(
  options: ExpoFsClientOptions,
  legacyFs: LegacyFileSystem,
  diagnosticSecrets: readonly string[] = [],
): ExpoFsClient {
  const { resolvePath, toUri } = options.paths;
  const expandedSecrets = expandDiagnosticSecrets(diagnosticSecrets);

  const argTypeError = () =>
    Object.assign(new TypeError('The "path" argument must be of type string'), {
      code: 'ERR_INVALID_ARG_TYPE',
    });

  const makeParent = (path: string): Promise<void> =>
    ensureExpoDirectory(legacyFs, toUri(parentDir(path)));

  const deleteIdempotent = (path: string): Promise<void> =>
    deleteExpoIdempotent(legacyFs, toUri(path), path);

  const readFile = async (
    rawPath: unknown,
    rawOptions?: unknown,
  ): Promise<string | Buffer> => {
    // isomorphic-git probes the fs with readFile() and no argument: reject cleanly.
    if (typeof rawPath !== 'string') throw argTypeError();
    const path = resolvePath(rawPath);
    try {
      if (readEncoding(rawOptions) === 'utf8') {
        return await legacyFs.readAsStringAsync(toUri(path), {
          encoding: 'utf8',
        });
      }
      const b64 = await legacyFs.readAsStringAsync(toUri(path), {
        encoding: 'base64',
      });
      return Buffer.from(b64, 'base64');
    } catch (err) {
      throw toFsError(err, path);
    }
  };

  const writeFile = async (
    rawPath: unknown,
    data: unknown,
    rawOptions?: unknown,
  ): Promise<void> => {
    if (typeof rawPath !== 'string') throw argTypeError();
    if (typeof data !== 'string' && !(data instanceof Uint8Array))
      throw argTypeError();
    const path = resolvePath(rawPath);
    try {
      await makeParent(path);
      if (typeof data === 'string') {
        await legacyFs.writeAsStringAsync(toUri(path), data, {
          encoding: readEncoding(rawOptions) === 'base64' ? 'base64' : 'utf8',
        });
      } else {
        await legacyFs.writeAsStringAsync(
          toUri(path),
          Buffer.from(data).toString('base64'),
          { encoding: 'base64' },
        );
      }
    } catch (err) {
      throw toFsError(err, path);
    }
  };

  const mkdir = async (rawPath: unknown): Promise<void> => {
    if (typeof rawPath !== 'string') throw argTypeError();
    const path = resolvePath(rawPath);
    try {
      await legacyFs.makeDirectoryAsync(toUri(path), {
        intermediates: true,
      });
    } catch (err) {
      throw toFsError(err, path);
    }
  };

  const readdir = async (rawPath: unknown): Promise<string[]> => {
    if (typeof rawPath !== 'string') throw argTypeError();
    const path = resolvePath(rawPath);
    try {
      return await legacyFs.readDirectoryAsync(toUri(path));
    } catch (err) {
      throw toFsError(err, path);
    }
  };

  const rmdir = async (rawPath: unknown): Promise<void> => {
    if (typeof rawPath !== 'string') throw argTypeError();
    await deleteIdempotent(resolvePath(rawPath));
  };

  const unlink = async (rawPath: unknown): Promise<void> => {
    if (typeof rawPath !== 'string') throw argTypeError();
    await deleteIdempotent(resolvePath(rawPath));
  };

  const rename = async (rawSrc: unknown, rawDst: unknown): Promise<void> => {
    if (typeof rawSrc !== 'string' || typeof rawDst !== 'string')
      throw argTypeError();
    const src = resolvePath(rawSrc);
    const dst = resolvePath(rawDst);
    try {
      await makeParent(dst);
    } catch (err) {
      throw toFsError(err, parentDir(dst));
    }
    try {
      await legacyFs.moveAsync({ from: toUri(src), to: toUri(dst) });
    } catch (err) {
      throw toFsError(err, src);
    }
  };

  const getStats = async (
    rawPath: unknown,
    operation: 'stat' | 'lstat',
  ): Promise<FsStats> => {
    if (typeof rawPath !== 'string') throw argTypeError();
    const path = resolvePath(rawPath);
    try {
      const info = await legacyFs.getInfoAsync(toUri(path));
      if (!info.exists) {
        throw Object.assign(new Error(`ENOENT: ${operation} '${path}'`), {
          code: 'ENOENT',
        });
      }
      return toStats(info);
    } catch (err) {
      throw toFsError(err, path);
    }
  };

  const stat = (rawPath: unknown): Promise<FsStats> =>
    getStats(rawPath, 'stat');

  const lstat = (rawPath: unknown): Promise<FsStats> =>
    getStats(rawPath, 'lstat');

  const readlink = async (): Promise<never> => {
    throw new Error('symlinks not supported');
  };

  const symlink = async (): Promise<never> => {
    throw new Error('symlinks not supported');
  };

  // One wrapper for every operation: emit a single structured diagnostic that
  // identifies the operation and path for unexpected failures, stay silent for
  // the expected ENOENT and invalid-argument probes, then rethrow unchanged.
  const withDiagnostics = <A extends unknown[], R>(
    op: string,
    fn: (...args: A) => Promise<R>,
  ): ((...args: A) => Promise<R>) => {
    return async (...args: A) => {
      try {
        return await fn(...args);
      } catch (err) {
        const code = (err as { code?: unknown } | null)?.code;
        if (code !== 'ENOENT' && code !== 'ERR_INVALID_ARG_TYPE') {
          emitDiagnostic(
            options,
            {
              level: 'error',
              scope: 'git.fs',
              message: `filesystem operation failed: ${op}`,
              error: err,
              details: {
                op,
                path: typeof args[0] === 'string' ? args[0] : String(args[0]),
              },
            },
            expandedSecrets,
          );
        }
        throw err;
      }
    };
  };

  const promises: ExpoFsPromises = {
    readFile: withDiagnostics('readFile', readFile),
    writeFile: withDiagnostics('writeFile', writeFile),
    mkdir: withDiagnostics('mkdir', mkdir),
    readdir: withDiagnostics('readdir', readdir),
    rmdir: withDiagnostics('rmdir', rmdir),
    unlink: withDiagnostics('unlink', unlink),
    rename: withDiagnostics('rename', rename),
    stat: withDiagnostics('stat', stat),
    lstat: withDiagnostics('lstat', lstat),
    readlink: withDiagnostics('readlink', readlink),
    symlink: withDiagnostics('symlink', symlink),
  };
  return {
    promises,
    withDiagnosticSecrets: (secrets) =>
      buildExpoFsClient(options, legacyFs, [...diagnosticSecrets, ...secrets]),
  };
}

/**
 * Create the promises-style Expo filesystem client over the supplied path
 * closures and LegacyFS API.
 *
 * Overload contract:
 * - When `options.legacyFs` is supplied (required), the client is built
 *   synchronously and returned directly as an `ExpoFsClient` — no Promise. This
 *   supports synchronous per-mount `useValue` composition in consumers that
 *   already hold a statically imported LegacyFS.
 * - When `legacyFs` is omitted, the built-in default LegacyFS loader
 *   (`defaultLegacyFsLoader`, overridable through the @internal
 *   `defaults.loadLegacyFs` test seam) loads `expo-file-system/legacy` lazily
 *   on invocation and a `Promise<ExpoFsClient>` is returned.
 *
 * A wide-typed `ExpoFsClientOptions` variable returns the explicit union
 * `ExpoFsClient | Promise<ExpoFsClient>`, because its runtime contents determine
 * the branch. Use `ExpoFsClientOptionsWithLegacyFs` for a direct client or
 * `ExpoFsClientOptionsWithoutLegacyFs` for a Promise; `await` remains safe for
 * every form. No static Expo import is added and the pure root is unaffected.
 */
export function createExpoFsClient(
  options: ExpoFsClientOptionsWithLegacyFs,
): ExpoFsClient;
export function createExpoFsClient(
  options: ExpoFsClientOptionsWithoutLegacyFs,
): Promise<ExpoFsClient>;
export function createExpoFsClient(
  options: ExpoFsClientOptions,
): ExpoFsClient | Promise<ExpoFsClient>;
export function createExpoFsClient(
  options: ExpoFsClientOptions,
): ExpoFsClient | Promise<ExpoFsClient> {
  if (options.legacyFs) {
    return buildExpoFsClient(options, options.legacyFs);
  }
  const loadLegacyFs = options.defaults?.loadLegacyFs ?? defaultLegacyFsLoader;
  return loadLegacyFs().then((legacyFs) =>
    buildExpoFsClient(options, legacyFs),
  );
}
