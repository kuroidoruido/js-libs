export type CloneError =
  | 'auth'
  | 'not-found'
  | 'network'
  | 'invalid-url'
  | 'internal';

export type CloneFailure = {
  readonly ok: false;
  readonly error: CloneError;
  /**
   * Raw, unsanitized detail (usually the caught error message). Unlike
   * diagnostic entries, workflow outcomes are not redacted: callers must
   * sanitize this value with `redactDiagnosticText` before logging or
   * persisting it, since it can contain credential-bearing URLs.
   */
  readonly detail?: string;
};

export type CloneOutcome =
  | { readonly ok: true; readonly branch: string }
  | CloneFailure;

export type RebaseResult = 'up-to-date' | 'fast-forward' | 'rebased';

export type PullError = 'conflict' | 'auth' | 'network';

export type PullRebaseOutcome =
  | { readonly ok: true; readonly result: RebaseResult }
  | { readonly ok: false; readonly error: PullError };

export type PushError = 'conflict' | 'auth' | 'network';

export type PushOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: PushError };

export type SyncOutcome = PullRebaseOutcome;

export type SyncNowError = PullError | 'io';

export type SyncNowOutcome =
  | {
      readonly ok: true;
      readonly committed: boolean;
      readonly result: RebaseResult;
    }
  | {
      readonly ok: false;
      readonly error: SyncNowError;
      readonly commitCompleted: boolean;
    };

export type CommitOutcome =
  | { readonly ok: true; readonly committed: boolean }
  | { readonly ok: false; readonly error: SyncNowError };

export type GitErrorKind =
  | 'conflict'
  | 'auth'
  | 'not-found'
  | 'network'
  | 'internal';

/** The error type crossing a Git port boundary. */
export class GitError extends Error {
  constructor(
    readonly kind: GitErrorKind,
    message?: string,
    options?: { cause?: unknown },
  ) {
    super(message ?? kind, options);
    this.name = 'GitError';
  }
}

/** Map a port-boundary error to a pull-rebase failure kind. */
export function asPullError(err: unknown): PullError {
  if (err instanceof GitError) {
    return err.kind === 'conflict'
      ? 'conflict'
      : err.kind === 'auth'
        ? 'auth'
        : 'network';
  }
  return /conflict/i.test((err as Error)?.message ?? '')
    ? 'conflict'
    : 'network';
}

/** Message wordings that identify a push rejected because the remote advanced. */
const REMOTE_ADVANCE_WORDING =
  /non-fast-forward|not-fast-forward|not a simple fast-forward|fetch first|remote contains work/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Failed ref updates inside a GitPushError-style `data.result.refs` payload. */
function hasRemoteAdvanceRefFailure(data: Record<string, unknown>): boolean {
  const result = data.result;
  if (!isRecord(result)) return false;
  const refs: unknown = result.refs;
  const entries = Array.isArray(refs)
    ? refs
    : isRecord(refs)
      ? Object.values(refs)
      : [];
  return entries.some(
    (entry) =>
      isRecord(entry) &&
      entry.ok === false &&
      typeof entry.error === 'string' &&
      REMOTE_ADVANCE_WORDING.test(entry.error),
  );
}

/** Structural remote-advance rejection evidence carried by one error level. */
function hasRemoteAdvancePayload(error: Record<string, unknown>): boolean {
  const data = error.data;
  if (!isRecord(data)) return false;
  if (
    (error.name === 'PushRejectedError' ||
      error.code === 'PushRejectedError') &&
    data.reason === 'not-fast-forward'
  ) {
    return true;
  }
  return hasRemoteAdvanceRefFailure(data);
}

/**
 * Map a port-boundary error to a push failure kind. A push rejected because
 * the remote advanced maps to `conflict`; authentication stays explicit and
 * every other failure remains `network`. Structural payloads and conservative
 * message wording are recognized on the error and its preserved `cause`
 * chain, without importing any transport implementation.
 */
export function asPushError(err: unknown): PushError {
  if (err instanceof GitError && err.kind === 'auth') return 'auth';
  const seen = new Set<unknown>();
  let current: unknown = err;
  while (isRecord(current) && !seen.has(current)) {
    seen.add(current);
    if (hasRemoteAdvancePayload(current)) return 'conflict';
    if (
      typeof current.message === 'string' &&
      REMOTE_ADVANCE_WORDING.test(current.message)
    ) {
      return 'conflict';
    }
    current = current.cause;
  }
  return 'network';
}
