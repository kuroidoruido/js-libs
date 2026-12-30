import { GitError, type GitErrorKind } from '@anthonypena/git-core';

/**
 * Raw transport failures carry their HTTP status in `data.statusCode`
 * (isomorphic-git `HttpError`) or, for Node-style failures, in `code`.
 */
function errorStatus(err: unknown): number | string | undefined {
  const e = err as {
    code?: unknown;
    data?: { statusCode?: unknown };
  } | null;
  const status = e?.data?.statusCode ?? e?.code;
  return typeof status === 'number' || typeof status === 'string'
    ? status
    : undefined;
}

const NETWORK_MESSAGE =
  /network request failed|failed to fetch|networkerror|ECONN|ENOTFOUND|EAI_AGAIN/i;

/** Map a raw transport failure to a stable git-core `GitError` kind. */
function toGitErrorKind(err: unknown): GitErrorKind {
  const status = errorStatus(err);
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'not-found';
  // Other HTTP errors carry a numeric status.
  if (typeof status === 'number') return 'network';
  // No HTTP status: fetch-level failure (DNS, TLS, blocked) or an internal error.
  const message = (err as Error | null)?.message ?? '';
  if (NETWORK_MESSAGE.test(message)) return 'network';
  return 'internal';
}

/**
 * The one mapping the port boundary needs: wrap any raw isomorphic-git /
 * filesystem / network failure as a git-core {@link GitError}. HTTP 401/403
 * always remain authentication failures; a merge-conflict message takes
 * precedence over the other status-based mappings.
 *
 * The raw message is preserved and the raw error rides along as `cause`, so
 * structured payloads (`PushRejectedError` with `data.reason`, `GitPushError`
 * with `data.result.refs`) stay classifiable by the git-core retry mappers
 * (`asPushError` / `asPullError`) through the cause chain.
 */
export function toGitError(err: unknown): GitError {
  const message = (err as Error | null)?.message ?? '';
  const status = errorStatus(err);
  if (status === 401 || status === 403) {
    return new GitError('auth', message, { cause: err });
  }
  if (/conflict/i.test(message)) {
    return new GitError('conflict', message, { cause: err });
  }
  return new GitError(toGitErrorKind(err), message, { cause: err });
}
