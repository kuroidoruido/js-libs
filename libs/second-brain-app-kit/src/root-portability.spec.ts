import { describe, expect, it, vi } from 'vitest';

const loads = vi.hoisted(() => ({
  expoGit: 0,
  expoFs: 0,
  expoFileSystem: 0,
  expoLegacyFileSystem: 0,
}));

vi.mock('@anthonypena/git-expo/git', () => {
  loads.expoGit += 1;
  return { createExpoGitPort: vi.fn() };
});
vi.mock('@anthonypena/git-expo/fs', () => {
  loads.expoFs += 1;
  return {};
});
vi.mock('expo-file-system', () => {
  loads.expoFileSystem += 1;
  return {};
});
vi.mock('expo-file-system/legacy', () => {
  loads.expoLegacyFileSystem += 1;
  return {};
});

describe('root entry portability', () => {
  it('imports contracts, codec and registry without loading Expo modules', async () => {
    const root = await import('./index');

    expect(root.decodeCanonicalConfig).toBeTypeOf('function');
    expect(root.RepositoryRegistry).toBeTypeOf('function');
    expect(root.GitCoreRepositoryHandle).toBeTypeOf('function');
    expect(loads).toEqual({
      expoGit: 0,
      expoFs: 0,
      expoFileSystem: 0,
      expoLegacyFileSystem: 0,
    });
  });
});
