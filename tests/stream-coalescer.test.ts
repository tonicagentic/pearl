import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FRAME_MS,
  StreamCoalescer,
  TextDeltaCoalescer,
  type CoalesceScheduler,
} from "../lib/stream-coalescer.ts";

/** Deterministic scheduler: flush callbacks when `tick(ms)` advances past due. */
function fakeScheduler() {
  let now = 0;
  const timers: { due: number; fn: () => void }[] = [];
  const scheduler: CoalesceScheduler = {
    schedule(fn, ms) {
      const due = now + ms;
      const entry = { due, fn };
      timers.push(entry);
      return () => {
        const i = timers.indexOf(entry);
        if (i >= 0) timers.splice(i, 1);
      };
    },
  };
  return {
    scheduler,
    tick(ms: number) {
      now += ms;
      const due = timers.filter((t) => t.due <= now);
      for (const t of due) {
        const i = timers.indexOf(t);
        if (i >= 0) timers.splice(i, 1);
        t.fn();
      }
    },
    get now() {
      return now;
    },
  };
}

test("coalescer batches a burst faster than frame rate into one publish", () => {
  const publishes: string[][] = [];
  const clock = fakeScheduler();
  const coalescer = new StreamCoalescer<string>(
    (batch) => {
      publishes.push(batch);
    },
    { intervalMs: FRAME_MS, scheduler: clock.scheduler },
  );

  for (let i = 0; i < 120; i++) {
    coalescer.enqueue("x");
  }
  clock.tick(FRAME_MS);
  coalescer.flushNow();

  assert.equal(publishes.length, 1, "one burst within a frame should be one publish");
  assert.equal(publishes[0]!.join("").length, 120);
});

test("coalescer keeps up within one frame at 120 tokens/sec", () => {
  const sourceCount = 240; // 2 seconds at 120 tps
  // One 8ms frame at 120 tps is ~1 token; allow a small scheduler cushion.
  const maxLag = 4;
  let published = 0;
  let maxObservedLag = 0;
  let sourceLength = 0;

  const clock = fakeScheduler();
  const coalescer = new StreamCoalescer<string>(
    (batch) => {
      published += batch.reduce((n, s) => n + s.length, 0);
      maxObservedLag = Math.max(maxObservedLag, sourceLength - published);
    },
    { intervalMs: FRAME_MS, scheduler: clock.scheduler },
  );

  // 120 tps → one token every ~8.33ms. Advance clock in 8ms steps.
  const msPerToken = 1000 / 120;
  for (let i = 0; i < sourceCount; i++) {
    sourceLength += 1;
    coalescer.enqueue("x");
    clock.tick(msPerToken);
  }
  coalescer.flushNow();

  assert.equal(published, sourceCount, "all tokens must be delivered");
  assert.ok(
    maxObservedLag <= maxLag,
    `published length lagged source by ${maxObservedLag} tokens (max ${maxLag})`,
  );
});

test("flushNow emits a pending batch without waiting", () => {
  const publishes: string[][] = [];
  const clock = fakeScheduler();
  const coalescer = new StreamCoalescer<string>(
    (batch) => {
      publishes.push(batch);
    },
    { intervalMs: 1_000, scheduler: clock.scheduler },
  );

  coalescer.enqueue("a");
  coalescer.enqueue("b");
  assert.equal(publishes.length, 0);
  coalescer.flushNow();
  assert.deepEqual(publishes, [["a", "b"]]);
});

test("TextDeltaCoalescer merges into one assignment per flush", () => {
  const values: string[] = [];
  const clock = fakeScheduler();
  const coalescer = new TextDeltaCoalescer(
    (delta) => {
      values.push(delta);
    },
    { intervalMs: 50, scheduler: clock.scheduler },
  );

  coalescer.enqueue("hel");
  coalescer.enqueue("lo");
  coalescer.enqueue("!");
  coalescer.flushNow();

  assert.deepEqual(values, ["hello!"]);
});
