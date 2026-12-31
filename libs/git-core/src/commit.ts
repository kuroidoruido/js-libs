import type {
  CommitAndSyncOptions,
  CommitOptions,
  GitPort,
  StatusRow,
} from './contracts';
import { emitDiagnostic } from './diagnostics';
import { asPullError, type CommitOutcome, type SyncNowOutcome } from './errors';
import { syncRepository } from './sync';

function isUnderRoot(filepath: string, rootPath: string): boolean {
  return (
    !rootPath || filepath === rootPath || filepath.startsWith(`${rootPath}/`)
  );
}

function hasChanges(row: StatusRow): boolean {
  return row[1] !== row[2] || row[2] !== row[3];
}

async function commitChangesWithSecrets(
  git: GitPort,
  options: CommitOptions,
  secrets: readonly string[],
): Promise<CommitOutcome> {
  const { author, message, rootPath } = options;
  try {
    const matrix = (await git.statusMatrix()).filter((row) =>
      isUnderRoot(row[0], rootPath),
    );
    const changed = matrix.filter(hasChanges);
    let committed = false;
    if (changed.length > 0) {
      for (const row of changed) {
        if (row[2] === 0) await git.removeFile(row[0]);
        else await git.addFile(row[0]);
      }
      await git.commit(message, author);
      committed = true;
      emitDiagnostic(
        options,
        {
          level: 'info',
          scope: 'git.commitAndSync',
          message: 'committed',
          details: { files: changed.length, message },
        },
        secrets,
      );
    }
    return { ok: true, committed };
  } catch (err) {
    emitDiagnostic(
      options,
      {
        level: 'error',
        scope: 'git.commitAndSync',
        message: 'commit failed',
        error: err,
        details: { rootPath },
      },
      secrets,
    );
    return { ok: false, error: asPullError(err) };
  }
}

/** Stage and commit changes under the supplied root path. */
export async function commitChanges(
  git: GitPort,
  options: CommitOptions,
): Promise<CommitOutcome> {
  return commitChangesWithSecrets(git, options, []);
}

/** Commit once, then perform one synchronization, preserving commit completion in failures. */
export async function commitAndSync(
  git: GitPort,
  options: CommitAndSyncOptions,
): Promise<SyncNowOutcome> {
  const secrets = [options.credentials.username, options.credentials.password];
  try {
    const currentBranch = await git.currentBranch();
    if (currentBranch !== options.branch) {
      emitDiagnostic(
        options,
        {
          level: 'error',
          scope: 'git.commitAndSync',
          message: 'commit-and-sync branch mismatch',
          details: { expectedBranch: options.branch, currentBranch },
        },
        secrets,
      );
      return { ok: false, error: 'conflict', commitCompleted: false };
    }
  } catch (err) {
    emitDiagnostic(
      options,
      {
        level: 'error',
        scope: 'git.commitAndSync',
        message: 'commit-and-sync branch check failed',
        error: err,
        details: { branch: options.branch },
      },
      secrets,
    );
    return { ok: false, error: asPullError(err), commitCompleted: false };
  }

  const committed = await commitChangesWithSecrets(git, options, secrets);
  if (!committed.ok)
    return { ok: false, error: committed.error, commitCompleted: false };

  try {
    const outcome = await syncRepository(git, options);
    if (!outcome.ok)
      return { ok: false, error: outcome.error, commitCompleted: true };
    return { ok: true, committed: committed.committed, result: outcome.result };
  } catch (err) {
    emitDiagnostic(
      options,
      {
        level: 'error',
        scope: 'git.commitAndSync',
        message: 'commit-and-sync failed',
        error: err,
        details: { rootPath: options.rootPath },
      },
      secrets,
    );
    return { ok: false, error: asPullError(err), commitCompleted: true };
  }
}
