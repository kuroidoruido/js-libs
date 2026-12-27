/**
 * A Node-backed fake of the Expo `LegacyFileSystem` structural interface.
 *
 * It maps the `file://` URIs the composed port produces back onto real local
 * paths under a temporary document directory, so the full composed
 * `@anthonypena/git-expo/git` port can run end to end under plain Node against
 * the real local Smart HTTP fixture — no Expo runtime and no emulator.
 *
 * This fake lives in the integration test tree only; it is not part of the
 * published package.
 */
import { Buffer } from 'buffer';
import * as nodeFs from 'node:fs/promises';
import { decodeUriPath } from '../paths';
import type { ExpoFileInfo } from '../fs-helpers';
import type { LegacyFileSystem } from '../fs';

/** Convert a `file://` URI (or plain path) to a local filesystem path. */
function uriToPath(uri: string): string {
  return decodeUriPath(uri.replace(/^file:\/\//, ''));
}

/** Create a Node-backed LegacyFS fake rooted at real local paths. */
export function createNodeLegacyFs(): LegacyFileSystem {
  return {
    async readAsStringAsync(fileUri, options) {
      const path = uriToPath(fileUri);
      if (options?.encoding === 'base64') {
        const data = await nodeFs.readFile(path);
        return data.toString('base64');
      }
      return nodeFs.readFile(path, 'utf8');
    },

    async writeAsStringAsync(fileUri, contents, options) {
      const path = uriToPath(fileUri);
      if (options?.encoding === 'base64') {
        await nodeFs.writeFile(path, Buffer.from(contents, 'base64'));
      } else {
        await nodeFs.writeFile(path, contents, 'utf8');
      }
    },

    async makeDirectoryAsync(fileUri, options) {
      await nodeFs.mkdir(uriToPath(fileUri), {
        recursive: options?.intermediates ?? false,
      });
    },

    async deleteAsync(fileUri, options) {
      await nodeFs.rm(uriToPath(fileUri), {
        recursive: true,
        force: options?.idempotent ?? false,
      });
    },

    async readDirectoryAsync(fileUri) {
      return nodeFs.readdir(uriToPath(fileUri));
    },

    async moveAsync({ from, to }) {
      await nodeFs.rename(uriToPath(from), uriToPath(to));
    },

    async getInfoAsync(fileUri): Promise<ExpoFileInfo> {
      const path = uriToPath(fileUri);
      try {
        const stats = await nodeFs.stat(path);
        return {
          exists: true,
          isDirectory: stats.isDirectory(),
          size: stats.size,
          // Expo reports seconds since epoch; the stats helper multiplies by 1000.
          modificationTime: stats.mtimeMs / 1000,
        };
      } catch {
        return { exists: false, isDirectory: false };
      }
    },
  };
}
