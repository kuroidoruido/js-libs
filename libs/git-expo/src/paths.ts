/**
 * Pure path and URI helpers for the Expo Git sandbox.
 *
 * This module is deliberately free of any Expo or React Native import so the
 * package root stays importable under bare Node. Every value that used to be
 * read from `expo-file-system/legacy` at module load (the document directory)
 * or hardcoded (the application repository name) is now supplied by the caller
 * through {@link createPaths}.
 */

/**
 * Strip the `file://` scheme and percent-decode until the value is stable.
 *
 * Expo Go's `documentDirectory` can be double-encoded (for example `%2540`
 * for `@`), so decoding repeats until a pass changes nothing. An invalid
 * escape stops the loop cleanly and preserves the text decoded so far instead
 * of throwing.
 */
export function decodeUriPath(uri: string): string {
  let p = uri.replace(/^file:\/\//, '');
  for (let prev = ''; prev !== p; ) {
    prev = p;
    try {
      p = decodeURIComponent(p);
    } catch {
      break;
    }
  }
  return p;
}

/** Parent directory of a path, without importing `path`. */
export function parentDir(p: string): string {
  const i = p.lastIndexOf('/');
  return i > 0 ? p.slice(0, i) : '/';
}

/** Encode each path segment while preserving `/` separators. */
function encodePathSegments(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/** Caller-supplied identity and layout for one repository sandbox. */
export interface PathFactoryOptions {
  /**
   * The Expo document directory URI, exactly as `expo-file-system/legacy`
   * provides it (properly encoded, possibly double-encoded in Expo Go).
   * `undefined`/`null`/empty fall back to the documented empty-directory
   * behavior: relative repository paths and segment-encoded absolute
   * `file:///…` URIs.
   */
  readonly documentDirectory?: string | null;
  /** Repository directory name inside the document directory (required; no hardcoded application name). */
  readonly repoDirName: string;
  /** Bare Git directory name inside the repository directory. Defaults to `repo.git`. */
  readonly gitDirName?: string;
  /** Worktree directory name inside the repository directory. Defaults to `work`. */
  readonly workDirName?: string;
}

/** The generated repository layout plus the path/URI closures over it. */
export interface ExpoPaths {
  /** The document directory URI as Expo provides it (encoded), or `` when absent. */
  readonly documentUri: string;
  /** The fully decoded document directory path, or `` when absent. */
  readonly documentPath: string;
  /** Plain decoded absolute path of the repository directory. */
  readonly repoDir: string;
  /** Plain decoded absolute path of the bare Git directory. */
  readonly gitDir: string;
  /** Plain decoded absolute path of the worktree directory. */
  readonly workDir: string;
  /**
   * Resolve an isomorphic-git path: absolute paths pass through (trailing
   * slashes and a trailing `/.` removed); workdir-relative paths anchor at the
   * generated worktree.
   */
  resolvePath(p: string): string;
  /**
   * Map a plain decoded path back onto an Expo `file://` URI: existing file
   * URIs pass through, paths under the decoded document directory preserve
   * Expo's encoded prefix and encode the decoded suffix segment by segment,
   * and other paths are segment-encoded. Relative fallbacks use `file:///…`.
   */
  toUri(p: string): string;
}

/**
 * Create the repository layout and path/URI closures for one caller-supplied
 * identity. No module-level Expo read and no embedded application name: the
 * same factory serves any repository name and any document directory.
 */
export function createPaths(options: PathFactoryOptions): ExpoPaths {
  const documentUri = options.documentDirectory ?? '';
  const documentPath = decodeUriPath(documentUri);
  const repoDir = `${documentPath}${options.repoDirName}`;
  const gitDir = `${repoDir}/${options.gitDirName ?? 'repo.git'}`;
  const workDir = `${repoDir}/${options.workDirName ?? 'work'}`;

  const resolvePath = (p: string): string => {
    if (p.startsWith('/'))
      return p.replace(/\/+$/, '').replace(/\/\.$/, '') || '/';
    return `${workDir}/${p}`.replace(/\/+/g, '/').replace(/\/\.$/, '');
  };

  const toUri = (p: string): string => {
    if (p.startsWith('file://')) return p;
    if (documentPath && p.startsWith(documentPath)) {
      // Keep Expo's own encoded prefix byte-for-byte, but encode the decoded
      // suffix too: spaces, @, % and Unicode must not leak into the URI.
      return `${documentUri}${encodePathSegments(p.slice(documentPath.length))}`;
    }
    // Relative fallback paths still need an absolute file URI path; without
    // the leading slash the first segment would become the URI authority.
    const absolutePath = p.startsWith('/') ? p : `/${p}`;
    return `file://${encodePathSegments(absolutePath)}`;
  };

  return {
    documentUri,
    documentPath,
    repoDir,
    gitDir,
    workDir,
    resolvePath,
    toUri,
  };
}
