import type { CloneOptions, GitPort, ServerRef } from './contracts';
import { emitDiagnostic } from './diagnostics';
import { GitError, type CloneOutcome } from './errors';

interface HeadBranch {
  readonly branch: string;
  readonly oid: string;
}

function advertisedHeads(refs: readonly ServerRef[]): HeadBranch[] {
  return refs
    .filter((ref) => ref.ref.startsWith('refs/heads/'))
    .map((ref) => ({
      branch: ref.ref.slice('refs/heads/'.length),
      oid: ref.oid,
    }));
}

function defaultBranch(
  heads: readonly HeadBranch[],
  headOid: string | undefined,
): string {
  const headBranch = heads.find((head) => head.oid === headOid)?.branch;
  return (
    headBranch ??
    (heads.some((head) => head.branch === 'main')
      ? 'main'
      : heads.some((head) => head.branch === 'master')
        ? 'master'
        : (heads[0]?.branch ?? 'main'))
  );
}

/** Clone a full single branch through explicit port primitives. */
export async function cloneRepository(
  git: GitPort,
  options: CloneOptions,
): Promise<CloneOutcome> {
  const { credentials, remoteName, remoteUrl, resetRepository } = options;
  const secrets = [credentials.username, credentials.password];
  emitDiagnostic(
    options,
    {
      level: 'info',
      scope: 'git.clone',
      message: 'start',
      details: {
        url: remoteUrl,
        repoUsername: credentials.username,
        hasToken: Boolean(credentials.password),
      },
    },
    secrets,
  );

  try {
    await resetRepository();
    const serverRefs = await git.listServerRefs(remoteUrl, credentials);
    const heads = advertisedHeads(serverRefs);
    const headOid = serverRefs.find((ref) => ref.ref === 'HEAD')?.oid;
    const branch = defaultBranch(heads, headOid);
    emitDiagnostic(
      options,
      {
        level: 'info',
        scope: 'git.clone',
        message: 'remote info',
        details: {
          headOid,
          heads: heads.map((head) => head.branch),
          refCount: serverRefs.length,
          defaultBranch: branch,
        },
      },
      secrets,
    );

    if (heads.length === 0)
      return { ok: false, error: 'not-found', detail: 'error.clone.emptyRepo' };

    await git.initRepo(branch);
    await git.addRemote(remoteUrl, { remoteName });
    await git.fetch(branch, credentials, { tags: false, remoteName });
    emitDiagnostic(
      options,
      {
        level: 'info',
        scope: 'git.clone',
        message: 'refs after fetch',
        details: { refs: await git.listRefs('refs') },
      },
      secrets,
    );

    const remoteOid = await git.resolveRef(
      `refs/remotes/${remoteName}/${branch}`,
    );
    await git.writeRef(`refs/heads/${branch}`, remoteOid, { force: true });
    await git.writeRef('HEAD', `ref: refs/heads/${branch}`, {
      symbolic: true,
      force: true,
    });
    await git.checkout(branch);
    const currentBranch = (await git.currentBranch()) ?? branch;
    emitDiagnostic(
      options,
      {
        level: 'info',
        scope: 'git.clone',
        message: 'ok',
        details: { branch: currentBranch },
      },
      secrets,
    );
    return { ok: true, branch: currentBranch };
  } catch (err) {
    emitDiagnostic(
      options,
      {
        level: 'error',
        scope: 'git.clone',
        message: 'clone failed',
        error: err,
        details: { url: remoteUrl },
      },
      secrets,
    );
    if (err instanceof GitError) {
      const error = err.kind === 'conflict' ? 'internal' : err.kind;
      return {
        ok: false,
        error,
        detail: err.kind === 'internal' ? err.message : undefined,
      };
    }
    return { ok: false, error: 'internal', detail: (err as Error)?.message };
  }
}
