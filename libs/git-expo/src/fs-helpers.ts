/**
 * Pure filesystem-error and stats helpers shared by the Expo filesystem
 * client. Structural input types keep this module free of any Expo import so
 * it stays testable under bare Node.
 */

/** Structural view of the Expo `FileInfo` the helpers read. */
export interface ExpoFileInfo {
  readonly exists: boolean;
  readonly isDirectory?: boolean;
  readonly size?: number;
  /** Seconds since epoch, as Expo reports it. */
  readonly modificationTime?: number;
}

/** The Node-style stats contract isomorphic-git's `normalizeStats` reads. */
export interface FsStats {
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
  size: number;
  mode: number;
  mtime: Date;
  mtimeMs: number;
  atimeMs: number;
  ctimeMs: number;
  birthtimeMs: number;
}

/**
 * Map an expo-file-system failure to a Node-style error isomorphic-git
 * understands. Missing-file reports (by `code` or by message wording) become
 * an `ENOENT` error; every unrelated error passes through unchanged.
 */
export function toFsError(err: unknown, path: string): Error {
  const e = err as { code?: string; message?: string } | null | undefined;
  const message =
    typeof e?.message === 'string'
      ? e.message
      : typeof err === 'string'
        ? err
        : '';
  if (
    e?.code === 'ENOENT' ||
    /FileNotFoundException|ENOENT|No such file|could not be found|does(?:n't| not) exist/i.test(
      message,
    )
  ) {
    return Object.assign(
      new Error(`ENOENT: no such file or directory, '${path}'`),
      { code: 'ENOENT' },
    );
  }
  if (err === null || err === undefined) {
    return Object.assign(new Error('Unknown filesystem error'), {
      cause: err,
    });
  }
  return err as Error;
}

/**
 * Convert structural Expo file information into the Node-compatible stats
 * contract. Modes distinguish a file (`0o100644`) from a directory
 * (`0o40755`); the modification time is multiplied by 1000 (Expo reports
 * seconds, Node uses milliseconds) and the related timestamps alias
 * consistently. `size` defaults to `0` and a missing modification time to the
 * epoch.
 */
export function toStats(info: ExpoFileInfo): FsStats {
  const mtimeMs = (info.modificationTime ?? 0) * 1000;
  return {
    isFile: () => !info.isDirectory,
    isDirectory: () => !!info.isDirectory,
    isSymbolicLink: () => false,
    size: info.size ?? 0,
    mode: info.isDirectory ? 0o40755 : 0o100644,
    mtime: new Date(mtimeMs),
    mtimeMs,
    atimeMs: mtimeMs,
    ctimeMs: mtimeMs,
    birthtimeMs: mtimeMs,
  };
}
