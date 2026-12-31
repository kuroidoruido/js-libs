import type { BranchOptions, GitPort } from './contracts';
import { emitDiagnostic } from './diagnostics';
import {
  asPullError,
  asPushError,
  GitError,
  type PullRebaseOutcome,
  type PushOutcome,
  type SyncOutcome,
} from './errors';

/** Fetch and integrate the remote branch with fast-forward or oldest-first replay. */
export async function pullRebase(
  git: GitPort,
  options: BranchOptions,
): Promise<PullRebaseOutcome> {
  const { branch, credentials, remoteName } = options;
  const branchRef = `refs/heads/${branch}`;
  const remoteRef = `refs/remotes/${remoteName}/${branch}`;
  const secrets = [credentials.username, credentials.password];
  emitDiagnostic(
    options,
    {
      level: 'info',
      scope: 'git.pullRebase',
      message: 'start',
      details: { branch, branchRef, remoteRef },
    },
    secrets,
  );

  try {
    await git.fetch(branch, credentials, { remoteName });
    emitDiagnostic(
      options,
      { level: 'info', scope: 'git.pullRebase', message: 'fetch ok' },
      secrets,
    );
    const localOid = await git.resolveRef(branchRef);
    const remoteOid =
      (await git.resolveRefOrNull(remoteRef)) ??
      (await git.resolveRef('FETCH_HEAD'));
    emitDiagnostic(
      options,
      {
        level: 'info',
        scope: 'git.pullRebase',
        message: 'refs resolved',
        details: { localOid, remoteOid },
      },
      secrets,
    );
    if (localOid === remoteOid) return { ok: true, result: 'up-to-date' };

    const bases = await git.findMergeBase([localOid, remoteOid]);
    const base = bases[0] as string;
    if (base === localOid) {
      await git.writeRef(branchRef, remoteOid, { force: true });
      await git.checkout(branch);
      return { ok: true, result: 'fast-forward' };
    }
    if (base === remoteOid) return { ok: true, result: 'up-to-date' };

    const remoteSet = new Set(
      (await git.log(remoteOid)).map((commit) => commit.oid),
    );
    const toReplay = (await git.log(localOid))
      .filter((commit) => !remoteSet.has(commit.oid))
      .map((commit) => commit.oid)
      .reverse();
    let rebasedOid: string | undefined;
    let finalizationStarted = false;
    try {
      await git.checkout(remoteOid);
      emitDiagnostic(
        options,
        {
          level: 'info',
          scope: 'git.pullRebase',
          message: 'replaying commits',
          details: { count: toReplay.length, oids: toReplay },
        },
        secrets,
      );
      for (const oid of toReplay) await git.cherryPick(oid);
      rebasedOid = await git.resolveRef('HEAD');
      const currentBranchOid = await git.resolveRef(branchRef);
      if (currentBranchOid !== localOid) {
        throw new GitError(
          'conflict',
          'Local branch advanced independently during rebase',
        );
      }
      finalizationStarted = true;
      await git.writeRef(branchRef, rebasedOid, { force: true });
      await git.checkout(branch);
    } catch (err) {
      try {
        const currentOid = await git.resolveRef(branchRef);
        if (currentOid === localOid) {
          await git.checkout(branch);
        } else if (finalizationStarted && currentOid === rebasedOid) {
          await git.writeRef(branchRef, localOid, { force: true });
          await git.checkout(branch);
        } else {
          emitDiagnostic(
            options,
            {
              level: 'error',
              scope: 'git.pullRebase',
              message: 'rebase recovery skipped',
              details: {
                branch,
                localOid,
                rebasedOid,
                currentOid,
                finalizationStarted,
              },
            },
            secrets,
          );
        }
      } catch (recoveryError) {
        emitDiagnostic(
          options,
          {
            level: 'error',
            scope: 'git.pullRebase',
            message: 'rebase recovery failed',
            error: recoveryError,
            details: { branch, localOid, rebasedOid, finalizationStarted },
          },
          secrets,
        );
      }
      throw err;
    }
    emitDiagnostic(
      options,
      { level: 'info', scope: 'git.pullRebase', message: 'rebased' },
      secrets,
    );
    return { ok: true, result: 'rebased' };
  } catch (err) {
    emitDiagnostic(
      options,
      {
        level: 'error',
        scope: 'git.pullRebase',
        message: 'pull-rebase failed',
        error: err,
        details: { branch },
      },
      secrets,
    );
    return { ok: false, error: asPullError(err) };
  }
}

/** Push one branch and mark its remote-tracking ref as pushed. */
export async function push(
  git: GitPort,
  options: BranchOptions,
): Promise<PushOutcome> {
  const { branch, credentials, remoteName } = options;
  const secrets = [credentials.username, credentials.password];
  try {
    await git.push(branch, credentials, { remoteName });
    const oid = await git.resolveRef(`refs/heads/${branch}`);
    await git.writeRef(`refs/remotes/${remoteName}/${branch}`, oid, {
      force: true,
    });
    emitDiagnostic(
      options,
      { level: 'info', scope: 'git.push', message: 'ok', details: { branch } },
      secrets,
    );
    return { ok: true };
  } catch (err) {
    emitDiagnostic(
      options,
      {
        level: 'error',
        scope: 'git.push',
        message: 'push failed',
        error: err,
        details: { branch },
      },
      secrets,
    );
    return { ok: false, error: asPushError(err) };
  }
}

/**
 * Perform one pull-rebase followed by one push attempt, then exactly one more
 * pull-rebase and push only when the first push is rejected because the remote
 * advanced. Authentication and ordinary network failures return immediately
 * without a retry. Success returns the latest completed pull-rebase result.
 */
export async function syncRepository(
  git: GitPort,
  options: BranchOptions,
): Promise<SyncOutcome> {
  const pull = await pullRebase(git, options);
  if (!pull.ok) return pull;
  const pushed = await push(git, options);
  if (pushed.ok) return pull;
  if (pushed.error !== 'conflict') return { ok: false, error: pushed.error };

  const retryPull = await pullRebase(git, options);
  if (!retryPull.ok) return retryPull;
  const retryPush = await push(git, options);
  if (!retryPush.ok) return { ok: false, error: retryPush.error };
  return retryPull;
}
