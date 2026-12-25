export type CloneError =
  | 'auth'
  | 'not-found'
  | 'network'
  | 'invalid-url'
  | 'internal';

export type CloneFailure = {
  readonly ok: false;
  readonly error: CloneError;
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

export type PushError = 'auth' | 'network';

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
