import { emitDiagnostic, type DiagnosticOptions } from './diagnostics';
import type { CommitOutcome, SyncNowOutcome, SyncOutcome } from './errors';

export const DEFAULT_COMMIT_DELAY_MS = 20_000;
export const DEFAULT_PUSH_DELAY_MS = 60_000;

/** Opaque timer handles keep the package independent from Node and DOM timer types. */
export interface SchedulerTiming {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface WriteSchedulerState {
  readonly pendingCount: number;
  readonly pendingMessageLines: readonly string[];
  readonly commitDueAt: number | null;
  readonly pushDueAt: number | null;
}

export interface WriteSchedulerOptions extends DiagnosticOptions {
  readonly commitOnly: (message: string) => Promise<CommitOutcome>;
  readonly commitAndSync: (message: string) => Promise<SyncNowOutcome>;
  readonly sync: () => Promise<SyncOutcome>;
  readonly refresh: () => void;
  readonly commitDelayMs?: number;
  readonly pushDelayMs?: number;
  readonly timing?: SchedulerTiming;
  readonly onStateChange?: (state: WriteSchedulerState) => void;
}

interface RuntimeTimerHost {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

const runtimeTimers = globalThis as unknown as RuntimeTimerHost;
const defaultTiming: SchedulerTiming = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) =>
    runtimeTimers.setTimeout(callback, delayMs),
  clearTimeout: (handle) => runtimeTimers.clearTimeout(handle),
};

/** Local-first, per-repository commit and push scheduling with injectable timing. */
export class WriteScheduler {
  private readonly timing: SchedulerTiming;
  private readonly commitDelayMs: number;
  private readonly pushDelayMs: number;
  private pendingMessages: string[] = [];
  private commitTimer: unknown = undefined;
  private pushTimer: unknown = undefined;
  private commitDeadline: number | null = null;
  private pushDeadline: number | null = null;

  constructor(private readonly options: WriteSchedulerOptions) {
    this.timing = options.timing ?? defaultTiming;
    this.commitDelayMs = options.commitDelayMs ?? DEFAULT_COMMIT_DELAY_MS;
    this.pushDelayMs = options.pushDelayMs ?? DEFAULT_PUSH_DELAY_MS;
  }

  get pendingCount(): number {
    return this.pendingMessages.length;
  }

  get pendingMessageLines(): readonly string[] {
    return [...this.pendingMessages];
  }

  get commitDueAt(): number | null {
    return this.commitDeadline;
  }

  get pushDueAt(): number | null {
    return this.pushDeadline;
  }

  /** Record one action and restart the full commit debounce delay. */
  record(message: string): void {
    this.pendingMessages.push(message);
    this.timing.clearTimeout(this.commitTimer);
    this.commitDeadline = this.timing.now() + this.commitDelayMs;
    this.commitTimer = this.timing.setTimeout(
      () => void this.commitNow(),
      this.commitDelayMs,
    );
    emitDiagnostic(this.options, {
      level: 'info',
      scope: 'git.writeScheduler',
      message: 'recorded',
      details: { message, pending: this.pendingMessages.length },
    });
    this.notifyState();
  }

  /** Clear pending timers, then commit if needed and synchronize exactly once. */
  async flush(): Promise<SyncNowOutcome> {
    this.timing.clearTimeout(this.commitTimer);
    this.timing.clearTimeout(this.pushTimer);
    this.commitTimer = undefined;
    this.pushTimer = undefined;
    this.commitDeadline = null;
    this.pushDeadline = null;
    this.notifyState();

    if (this.pendingMessages.length > 0) {
      const batch = this.pendingMessages;
      const message = batch.join('\n');
      this.pendingMessages = [];
      this.notifyState();
      let outcome: SyncNowOutcome;
      try {
        outcome = await this.options.commitAndSync(message);
      } catch (err) {
        this.restorePending(batch);
        emitDiagnostic(this.options, {
          level: 'error',
          scope: 'git.writeScheduler',
          message: 'flush failed',
          error: err,
          details: { phase: 'flush' },
        });
        throw err;
      }
      if (!outcome.ok && !outcome.commitCompleted) this.restorePending(batch);
      if (outcome.ok) this.options.refresh();
      return outcome;
    }

    const outcome = await this.options.sync();
    if (!outcome.ok)
      return { ok: false, error: outcome.error, commitCompleted: true };
    this.options.refresh();
    return { ok: true, committed: false, result: outcome.result };
  }

  private async commitNow(): Promise<void> {
    this.commitTimer = undefined;
    this.commitDeadline = null;
    if (this.pendingMessages.length === 0) {
      this.notifyState();
      return;
    }

    const batch = this.pendingMessages;
    const message = batch.join('\n');
    this.pendingMessages = [];
    this.notifyState();
    let outcome: CommitOutcome;
    try {
      outcome = await this.options.commitOnly(message);
    } catch (err) {
      this.restorePending(batch);
      emitDiagnostic(this.options, {
        level: 'error',
        scope: 'git.writeScheduler',
        message: 'commit failed',
        error: err,
        details: { phase: 'commit' },
      });
      return;
    }
    if (!outcome.ok) {
      this.restorePending(batch);
      emitDiagnostic(this.options, {
        level: 'error',
        scope: 'git.writeScheduler',
        message: 'commit failed',
        details: { error: outcome.error },
      });
      return;
    }

    if (outcome.committed) {
      emitDiagnostic(this.options, {
        level: 'info',
        scope: 'git.writeScheduler',
        message: 'committed',
        details: { message },
      });
    }
    this.schedulePush();
  }

  private restorePending(batch: readonly string[]): void {
    this.pendingMessages = [...batch, ...this.pendingMessages];
    this.notifyState();
  }

  private schedulePush(): void {
    this.timing.clearTimeout(this.pushTimer);
    this.pushDeadline = this.timing.now() + this.pushDelayMs;
    this.pushTimer = this.timing.setTimeout(
      () => void this.pushNow(),
      this.pushDelayMs,
    );
    this.notifyState();
  }

  private async pushNow(): Promise<void> {
    this.pushTimer = undefined;
    this.pushDeadline = null;
    this.notifyState();
    const outcome = await this.options.sync();
    emitDiagnostic(this.options, {
      level: 'info',
      scope: 'git.writeScheduler',
      message: outcome.ok
        ? `pushed (${outcome.result})`
        : `push failed (${outcome.error})`,
    });
    if (outcome.ok) this.options.refresh();
  }

  private notifyState(): void {
    this.options.onStateChange?.({
      pendingCount: this.pendingMessages.length,
      pendingMessageLines: [...this.pendingMessages],
      commitDueAt: this.commitDeadline,
      pushDueAt: this.pushDeadline,
    });
  }
}
