import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, test } from "node:test";

// Share only the durable row and recorded usage between two meter instances.
const fixture = `data:text/javascript,${encodeURIComponent(`
  export const state = { row: null, usage: [] };
  export const isDatabaseConfigured = () => true;
  export const recordUsage = async event => state.usage.push(event);
  export const sandboxCostCents = ({ durationMs }) => Math.ceil(durationMs / 60000);
  export const db = {
    insert: () => ({ values: row => ({
      onConflictDoNothing: async () => { state.row ??= row; }
    }) }),
    select: () => ({ from: () => ({ where: async () => state.row ? [state.row] : [] }) }),
    delete: () => ({ where: () => ({
      returning: async () => {
        const row = state.row;
        state.row = null;
        return row ? [row] : [];
      }
    }) }),
  };
`)}`;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (name === "@/lib/db/client" || name === "@/lib/billing/ledger") {
      return { shortCircuit: true, url: fixture };
    }
    return next(name, ctx);
  },
});
after(() => hooks.deregister());
const { state } = await import(fixture);
const opener = await import("../lib/billing/sandbox-meter.ts");
const closer = await import("../lib/billing/sandbox-meter.ts?worker=2");

test("reconciliation caps a timed-out VM and a resumed session bills only until early stop", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-15T12:00:00Z") });
  const input = { sandboxId: "same-name", userId: "owner", label: "coder", vcpus: 4 };
  const lifetime = 30 * 60_000;
  await opener.noteSandboxOpened({ ...input, billableUntil: new Date(Date.now() + lifetime) });
  t.mock.timers.tick(7 * 60 * 60_000);
  await closer.reconcileAgedOpenSandboxes();
  assert.equal(state.usage[0].metadata.durationMs, lifetime);
  assert.equal(state.usage[0].costCents, 30);

  await closer.noteSandboxOpened({ ...input, billableUntil: new Date(Date.now() + lifetime) });
  t.mock.timers.tick(2 * 60_000);
  await opener.noteSandboxStopped(input);
  await closer.noteSandboxStopped(input);
  assert.equal(state.usage.length, 2);
  assert.equal(state.usage[1].metadata.durationMs, 120_000);
  assert.notEqual(state.usage[0].idempotencyKey, state.usage[1].idempotencyKey);
  assert.equal(state.row, null);
});
