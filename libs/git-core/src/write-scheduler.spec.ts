import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommitOutcome, SyncNowOutcome, SyncOutcome } from './errors';
import {
  WriteScheduler,
  type SchedulerTiming,
  type WriteSchedulerOptions,
} from './write-scheduler';

const runtimeTimers = globalThis as unknown as Pick<
  SchedulerTiming,
  'setTimeout' | 'clearTimeout'
>;

function runtimeTiming(): SchedulerTiming {
  return {
    now: () => Date.now(),
    setTimeout: (callback, delayMs) =>
      runtimeTimers.setTimeout(callback, delayMs),
    clearTimeout: (handle) => runtimeTimers.clearTimeout(handle),
  };
}

function make(overrides: Partial<WriteSchedulerOptions> = {}) {
  const commitOnly = vi.fn(
    async (): Promise<CommitOutcome> => ({ ok: true, committed: true }),
  );
  const commitAndSync = vi.fn(
    async (): Promise<SyncNowOutcome> => ({
      ok: true,
      committed: true,
      result: 'up-to-date',
    }),
  );
  const sync = vi.fn(
    async (): Promise<SyncOutcome> => ({ ok: true, result: 'up-to-date' }),
  );
  const refresh = vi.fn((): void => {});
  const diagnostics = { emit: vi.fn() };
  const onStateChange = vi.fn();
  const timing = runtimeTiming();
  const scheduler = new WriteScheduler({
    commitOnly,
    commitAndSync,
    sync,
    refresh,
    diagnostics,
    onStateChange,
    namespace: 'scheduler-tests',
    timing,
    ...overrides,
  });
  return {
    scheduler,
    commitOnly,
    commitAndSync,
    sync,
    refresh,
    diagnostics,
    onStateChange,
  };
}

afterEach(() => vi.useRealTimers());

describe('WriteScheduler debouncing and observable state', () => {
  it('batches a burst into one commit and debounces the push independently', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly, sync, refresh } = make();
    scheduler.record('2026 - add Sandman Tome 1');
    scheduler.record('2026 - move Sandman Tome 1 to reading');

    vi.advanceTimersByTime(19_000);
    expect(commitOnly).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(commitOnly).toHaveBeenCalledWith(
      '2026 - add Sandman Tome 1\n2026 - move Sandman Tome 1 to reading',
    );
    expect(sync).not.toHaveBeenCalled();

    vi.advanceTimersByTime(59_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('restarts the full commit delay when a new action is recorded', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly } = make();
    scheduler.record('2026 - add A');
    await vi.advanceTimersByTimeAsync(15_000);
    scheduler.record('2026 - add B');

    await vi.advanceTimersByTimeAsync(15_000);
    expect(commitOnly).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(commitOnly).toHaveBeenCalledWith('2026 - add A\n2026 - add B');
  });

  it('honors custom commit and push delays', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly, sync } = make({
      commitDelayMs: 5_000,
      pushDelayMs: 7_000,
    });
    scheduler.record('custom delays');

    await vi.advanceTimersByTimeAsync(4_999);
    expect(commitOnly).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(commitOnly).toHaveBeenCalledTimes(1);
    expect(sync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(6_999);
    expect(sync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('exposes plain pending and deadline reads plus state callbacks', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { scheduler, onStateChange } = make();
    expect(scheduler.pendingCount).toBe(0);
    expect(scheduler.pendingMessageLines).toEqual([]);
    expect(scheduler.commitDueAt).toBeNull();
    expect(scheduler.pushDueAt).toBeNull();

    scheduler.record('2026 - add A');
    expect(scheduler.pendingCount).toBe(1);
    expect(scheduler.pendingMessageLines).toEqual(['2026 - add A']);
    expect(scheduler.commitDueAt).toBe(1_020_000);
    expect(scheduler.pushDueAt).toBeNull();
    expect(onStateChange).toHaveBeenLastCalledWith({
      pendingCount: 1,
      pendingMessageLines: ['2026 - add A'],
      commitDueAt: 1_020_000,
      pushDueAt: null,
    });

    vi.advanceTimersByTime(21_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(scheduler.commitDueAt).toBeNull();
    expect(scheduler.pushDueAt).toBe(1_081_000);
    vi.advanceTimersByTime(61_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(scheduler.pushDueAt).toBeNull();

    scheduler.record('2026 - add B');
    expect(scheduler.commitDueAt).toBe(1_102_000);
    await scheduler.flush();
    expect(scheduler.commitDueAt).toBeNull();
    expect(scheduler.pushDueAt).toBeNull();
    expect(scheduler.pendingCount).toBe(0);
  });
});

describe('WriteScheduler flush and failure recovery', () => {
  it('flushes pending messages immediately through one commit-and-sync without leaving timers', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly, commitAndSync, sync, refresh } = make();
    scheduler.record('2026 - add A');
    scheduler.record('2026 - reorder A');

    await expect(scheduler.flush()).resolves.toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(commitAndSync).toHaveBeenCalledWith(
      '2026 - add A\n2026 - reorder A',
    );
    expect(commitOnly).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(10 * 60_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(commitOnly).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it('flushes an empty scheduler with synchronization only', async () => {
    const { scheduler, commitOnly, commitAndSync, sync, refresh } = make();
    await expect(scheduler.flush()).resolves.toEqual({
      ok: true,
      committed: false,
      result: 'up-to-date',
    });
    expect(commitOnly).not.toHaveBeenCalled();
    expect(commitAndSync).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('reports an empty-flush synchronization failure without refreshing', async () => {
    const { scheduler, sync, refresh } = make();
    sync.mockResolvedValue({ ok: false, error: 'network' });
    await expect(scheduler.flush()).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: true,
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('restores a failed debounced commit without an automatic retry and lets flush retry it', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly, commitAndSync, sync } = make();
    commitOnly.mockResolvedValueOnce({ ok: false, error: 'io' });
    scheduler.record('2026 - add Fixture A');

    vi.advanceTimersByTime(21_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(scheduler.pendingMessageLines).toEqual(['2026 - add Fixture A']);
    expect(scheduler.pushDueAt).toBeNull();
    expect(sync).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(commitOnly).toHaveBeenCalledTimes(1);

    await expect(scheduler.flush()).resolves.toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(commitAndSync).toHaveBeenCalledWith('2026 - add Fixture A');
    expect(scheduler.pendingCount).toBe(0);
  });

  it('restores a failed debounced batch before actions recorded during the attempt', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly } = make();
    commitOnly.mockResolvedValueOnce({ ok: false, error: 'io' });
    scheduler.record('2026 - add Fixture A');
    vi.advanceTimersByTime(21_000);
    scheduler.record('2026 - add Fixture B');
    await vi.advanceTimersByTimeAsync(0);

    expect(scheduler.pendingMessageLines).toEqual([
      '2026 - add Fixture A',
      '2026 - add Fixture B',
    ]);
    vi.advanceTimersByTime(21_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(commitOnly).toHaveBeenNthCalledWith(
      2,
      '2026 - add Fixture A\n2026 - add Fixture B',
    );
    expect(scheduler.pendingCount).toBe(0);
  });

  it('restores a thrown debounced commit for the next write burst', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly } = make();
    commitOnly.mockRejectedValueOnce(new Error('fixture commit exception'));
    scheduler.record('2026 - add Fixture A');
    vi.advanceTimersByTime(21_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(scheduler.pendingMessageLines).toEqual(['2026 - add Fixture A']);

    scheduler.record('2026 - add Fixture B');
    vi.advanceTimersByTime(21_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(commitOnly).toHaveBeenNthCalledWith(
      2,
      '2026 - add Fixture A\n2026 - add Fixture B',
    );
    expect(scheduler.pendingCount).toBe(0);
  });

  it('schedules push after a successful no-op debounced commit attempt', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly, sync } = make();
    commitOnly.mockResolvedValueOnce({ ok: true, committed: false });
    scheduler.record('already committed elsewhere');
    vi.advanceTimersByTime(21_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(commitOnly).toHaveBeenCalledTimes(1);
    expect(sync).not.toHaveBeenCalled();

    vi.advanceTimersByTime(61_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('keeps a failed debounced push local without retrying or recommitting on the next flush', async () => {
    vi.useFakeTimers();
    const { scheduler, commitOnly, commitAndSync, sync, refresh, diagnostics } =
      make();
    sync.mockResolvedValueOnce({ ok: false, error: 'network' });
    scheduler.record('2026 - add Fixture A');
    vi.advanceTimersByTime(21_000);
    await vi.advanceTimersByTimeAsync(0);
    vi.advanceTimersByTime(61_000);
    await vi.advanceTimersByTimeAsync(0);

    expect(commitOnly).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(diagnostics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'info',
        scope: 'git.writeScheduler',
        message: 'push failed (network)',
      }),
    );
    vi.advanceTimersByTime(180_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledTimes(1);

    await expect(scheduler.flush()).resolves.toEqual({
      ok: true,
      committed: false,
      result: 'up-to-date',
    });
    expect(commitOnly).toHaveBeenCalledTimes(1);
    expect(commitAndSync).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('restores a failed flush batch before newer actions and retries it on the next flush', async () => {
    vi.useFakeTimers();
    const { scheduler, commitAndSync, sync, refresh } = make();
    commitAndSync.mockResolvedValueOnce({
      ok: false,
      error: 'network',
      commitCompleted: false,
    });
    scheduler.record('2026 - add Fixture A');
    scheduler.record('2026 - reorder Fixture A');
    const firstFlush = scheduler.flush();
    scheduler.record('2026 - add Fixture B');

    await expect(firstFlush).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: false,
    });
    expect(scheduler.pendingMessageLines).toEqual([
      '2026 - add Fixture A',
      '2026 - reorder Fixture A',
      '2026 - add Fixture B',
    ]);
    expect(refresh).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();

    await expect(scheduler.flush()).resolves.toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(commitAndSync).toHaveBeenNthCalledWith(
      2,
      '2026 - add Fixture A\n2026 - reorder Fixture A\n2026 - add Fixture B',
    );
    expect(commitAndSync).toHaveBeenCalledTimes(2);
    expect(scheduler.pendingCount).toBe(0);
  });

  it('does not restore or recommit a batch whose commit completed before a sync failure', async () => {
    const { scheduler, commitAndSync, sync, refresh } = make();
    commitAndSync.mockResolvedValueOnce({
      ok: false,
      error: 'network',
      commitCompleted: true,
    });
    scheduler.record('2026 - add Fixture A');

    await expect(scheduler.flush()).resolves.toEqual({
      ok: false,
      error: 'network',
      commitCompleted: true,
    });
    expect(scheduler.pendingCount).toBe(0);
    expect(refresh).not.toHaveBeenCalled();

    await expect(scheduler.flush()).resolves.toEqual({
      ok: true,
      committed: false,
      result: 'up-to-date',
    });
    expect(commitAndSync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('preserves a thrown flush rejection and restores its batch before newer actions', async () => {
    vi.useFakeTimers();
    const { scheduler, commitAndSync, refresh } = make();
    commitAndSync.mockRejectedValueOnce(new Error('fixture flush exception'));
    scheduler.record('2026 - add Fixture A');
    const firstFlush = scheduler.flush();
    scheduler.record('2026 - add Fixture B');

    await expect(firstFlush).rejects.toThrow('fixture flush exception');
    expect(scheduler.pendingMessageLines).toEqual([
      '2026 - add Fixture A',
      '2026 - add Fixture B',
    ]);
    expect(refresh).not.toHaveBeenCalled();

    await expect(scheduler.flush()).resolves.toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(commitAndSync).toHaveBeenNthCalledWith(
      2,
      '2026 - add Fixture A\n2026 - add Fixture B',
    );
    expect(scheduler.pendingCount).toBe(0);
  });
});

describe('WriteScheduler instance isolation', () => {
  it('keeps messages, timers and callbacks independent between two repositories', async () => {
    vi.useFakeTimers();
    const first = make({ namespace: 'first-repo' });
    const second = make({ namespace: 'second-repo' });
    first.scheduler.record('first action');
    second.scheduler.record('second action');

    await first.scheduler.flush();
    expect(first.commitAndSync).toHaveBeenCalledWith('first action');
    expect(second.commitAndSync).not.toHaveBeenCalled();
    expect(first.scheduler.pendingCount).toBe(0);
    expect(second.scheduler.pendingMessageLines).toEqual(['second action']);
    expect(second.sync).not.toHaveBeenCalled();

    await second.scheduler.flush();
    expect(second.commitAndSync).toHaveBeenCalledWith('second action');
    expect(first.commitAndSync).toHaveBeenCalledTimes(1);
    expect(second.scheduler.pendingCount).toBe(0);

    vi.advanceTimersByTime(10 * 60_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(first.commitOnly).not.toHaveBeenCalled();
    expect(second.commitOnly).not.toHaveBeenCalled();
    expect(first.sync).not.toHaveBeenCalled();
    expect(second.sync).not.toHaveBeenCalled();
  });
});

describe('README scheduler example', () => {
  it('runs the documented construction, recording and immediate flush example', async () => {
    vi.useFakeTimers();
    const timing = runtimeTiming();
    const commitOnly = vi.fn(
      async (): Promise<CommitOutcome> => ({ ok: true, committed: true }),
    );
    const commitAndSync = vi.fn(
      async (): Promise<SyncNowOutcome> => ({
        ok: true,
        committed: true,
        result: 'up-to-date',
      }),
    );
    const sync = vi.fn(
      async (): Promise<SyncOutcome> => ({ ok: true, result: 'up-to-date' }),
    );
    const refresh = vi.fn();
    const onStateChange = vi.fn();
    const scheduler = new WriteScheduler({
      commitOnly,
      commitAndSync,
      sync,
      refresh,
      namespace: 'docs',
      timing,
      onStateChange,
    });

    scheduler.record('Add book');
    scheduler.record('Move book to reading');
    const outcome = await scheduler.flush();

    expect(outcome).toEqual({
      ok: true,
      committed: true,
      result: 'up-to-date',
    });
    expect(commitAndSync).toHaveBeenCalledWith(
      'Add book\nMove book to reading',
    );
    expect(commitOnly).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onStateChange).toHaveBeenLastCalledWith({
      pendingCount: 0,
      pendingMessageLines: [],
      commitDueAt: null,
      pushDueAt: null,
    });
  });
});
