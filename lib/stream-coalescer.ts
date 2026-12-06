/**
 * Batches high-frequency stream items into roughly one display-frame publish
 * (~8ms). At 120 tokens/sec the wire delivers about one token per 120 Hz frame;
 * publishing each token to React dominates — this coalescer keeps the UI within
 * one frame of the source while emitting a single batch per interval.
 */

export type CoalesceScheduler = {
  readonly schedule: (fn: () => void, ms: number) => () => void;
};

/** ~8ms — one 120 Hz frame. Tuned so 120 tps stays within one publish of the wire. */
export const FRAME_MS = 8;

function defaultScheduler(): CoalesceScheduler {
  return {
    schedule(fn, ms) {
      if (
        typeof requestAnimationFrame === "function" &&
        typeof document !== "undefined"
      ) {
        const id = requestAnimationFrame(() => fn());
        return () => cancelAnimationFrame(id);
      }
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
}

export class StreamCoalescer<Item> {
  private pending: Item[] = [];
  private cancel: (() => void) | null = null;
  private readonly onFlush: (batch: Item[]) => void;
  private readonly intervalMs: number;
  private readonly scheduler: CoalesceScheduler;

  constructor(
    onFlush: (batch: Item[]) => void,
    options?: {
      readonly intervalMs?: number;
      readonly scheduler?: CoalesceScheduler;
    },
  ) {
    this.onFlush = onFlush;
    this.intervalMs = options?.intervalMs ?? FRAME_MS;
    this.scheduler = options?.scheduler ?? defaultScheduler();
  }

  enqueue(item: Item): void {
    this.pending.push(item);
    this.scheduleFlush();
  }

  enqueueAll(items: readonly Item[]): void {
    if (items.length === 0) return;
    this.pending.push(...items);
    this.scheduleFlush();
  }

  /** Drain immediately (structural stop, stream end, or test barrier). */
  flushNow(): void {
    if (this.cancel) {
      this.cancel();
      this.cancel = null;
    }
    this.drain();
  }

  private scheduleFlush(): void {
    if (this.cancel) return;
    this.cancel = this.scheduler.schedule(() => {
      this.cancel = null;
      this.drain();
    }, this.intervalMs);
  }

  private drain(): void {
    const batch = this.pending;
    this.pending = [];
    if (batch.length === 0) return;
    this.onFlush(batch);
  }
}

/** Coalesces string deltas into one assignment per display frame. */
export class TextDeltaCoalescer {
  private pending = "";
  private cancel: (() => void) | null = null;
  private readonly onFlush: (delta: string) => void;
  private readonly intervalMs: number;
  private readonly scheduler: CoalesceScheduler;

  constructor(
    onFlush: (delta: string) => void,
    options?: {
      readonly intervalMs?: number;
      readonly scheduler?: CoalesceScheduler;
    },
  ) {
    this.onFlush = onFlush;
    this.intervalMs = options?.intervalMs ?? FRAME_MS;
    this.scheduler = options?.scheduler ?? defaultScheduler();
  }

  enqueue(delta: string): void {
    if (!delta) return;
    this.pending += delta;
    this.scheduleFlush();
  }

  flushNow(): void {
    if (this.cancel) {
      this.cancel();
      this.cancel = null;
    }
    this.drain();
  }

  private scheduleFlush(): void {
    if (this.cancel) return;
    this.cancel = this.scheduler.schedule(() => {
      this.cancel = null;
      this.drain();
    }, this.intervalMs);
  }

  private drain(): void {
    const batch = this.pending;
    this.pending = "";
    if (!batch) return;
    this.onFlush(batch);
  }
}
