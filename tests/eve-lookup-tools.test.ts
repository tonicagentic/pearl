import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, beforeEach, test } from "node:test";

// Run the real eve definitions, request builders and pricing, without a DB or provider.
const fixture = `data:text/javascript,${encodeURIComponent(`
  export const state = { checks: [], charges: [], releases: [] };
  export const isBillingActive = async () => state.enabled;
  export const assertCanSpend = async (input) => {
    state.checks.push(input);
    return state.blocked ? { ok: false, reason: "cap_reached" }
      : { ok: true, reservationId: input.turn.reservationId };
  };
  export const recordUsage = async (entry) => {
    if (state.failRecord) throw new Error("ledger unavailable");
    state.charges.push(entry);
  };
  export const releaseReservation = async (id) => state.releases.push(id);
  export const surfaceTool = (tool) => () => tool;
  export const analysisSurfaceEnabled = () => true;
  export const imageSurfaceEnabled = () => true;
  export const latestUserHint = () => "";
  export const isPlanMode = () => false;
  export const planModeBlocked = () => {};
  export const currentVectorModelId = () => "quiverai/arrow-2";
  export const currentImageModelId = () => "meta/muse-image-1.0";
  export const GATEWAY_ZDR_PROVIDER_OPTIONS = {};
  export const contentTypeForWorkspacePath = () => "image/png";
  export const persistAgentFile = async () => {};
  export const persistAgentFileBinary = async () => { throw new Error("storage failed"); };
  export const putPrivateBlob = async () => {};
  export const generateText = async () => ({
    text: "incomplete", totalUsage: { inputTokens: 100, outputTokens: 200 }
  });
  export const generateImage = async () => ({
    image: { mediaType: "image/png", uint8Array: new Uint8Array() },
    providerMetadata: { gateway: { cost: "0.012" } }
  });
`)}`;
const mocked = new Set([
  "@/lib/billing/accounts", "@/lib/billing/ledger", "#lib/lane-state.js", "#lib/tool-exposure.js", "#lib/turn-context.js",
  "@/agent/tools/write_file", "@/agent/lib/design-files", "@/lib/agent/persist-agent-file",
  "@/lib/blob/private", "../agent.ts", "ai",
]);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (mocked.has(name) && context.parentURL?.includes("/agent/")) {
      return { shortCircuit: true, url: fixture };
    }
    return next(name, context);
  },
});
const { state } = await import(fixture);
const { default: flights } = await import("../agent/tools/search_flights.ts");
const { default: hotels } = await import("../agent/tools/search_hotels.ts");
const { default: places } = await import("../agent/tools/search_places.ts");
const { default: shopping } = await import("../agent/tools/search_shopping.ts");
const { default: weather } = await import("../agent/tools/get_weather.ts");
const { gatewayCostUsd } = await import("../agent/lib/tool-spend.ts");
const dynamic = Symbol.for("eve.dynamic");
const exa = (await import("../agent/tools/exa_agent_run.ts")).default[dynamic]();
const image = await (await import("../agent/tools/generate_image.ts")).default[dynamic]({ messages: async () => [] });
const svg = await (await import("../agent/tools/generate_svg.ts")).default[dynamic]({ messages: async () => [] });
const priorKey = process.env.PARALLEL_API_KEY;
after(() => {
  hooks.deregister();
  if (priorKey === undefined) delete process.env.PARALLEL_API_KEY;
  else process.env.PARALLEL_API_KEY = priorKey;
});
beforeEach(() => {
  process.env.PARALLEL_API_KEY = "test-only";
  Object.assign(state, { enabled: true, blocked: false, failRecord: false, checks: [], charges: [], releases: [] });
});

function context(toolName: string, id = "s1") {
  return {
    toolName, callId: "call_0", abortSignal: new AbortController().signal,
    session: { id, turn: { id: "turn_0" }, auth: { current: { principalId: "user1" } } },
  };
}

const route = { origin: "sfo", destination: "hnd", departDate: "2027-03-10", maxStops: 0 };
const stay = { destination: "Kyoto", checkIn: "2027-03-10", checkOut: "2027-03-13" };
for (const { name, field, tool, input, body } of [
  {
    name: "flights", field: "flights", tool: flights, input: route,
    body: { origin: "SFO", destination: "HND", departure_date: "2027-03-10", passengers: 1, max_stops: 0 },
  },
  {
    name: "hotels", field: "hotels", tool: hotels, input: { ...stay, maxPricePerNight: 205 },
    body: { destination: "Kyoto", check_in: stay.checkIn, check_out: stay.checkOut, guests: 1, max_price_per_night: 205 },
  },
  {
    name: "places", field: "places", tool: places, input: { query: "Coffee", location: "Oakland", openNow: false },
    body: { query: "Coffee", location: "Oakland", open_now: false },
  },
  {
    name: "shopping", field: "items", tool: shopping, input: { query: "Headphones", minPrice: 0, maxPrice: 120 },
    body: { query: "Headphones", min_price: 0, max_price: 120 },
  },
]) {
  test(`search_${name} translates parameters and charges once, not per item`, async (t) => {
    const ctx = context(`search_${name}`);
    assert.equal(tool.deferred, true);
    const requests: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
      requests.push([new URL(url).pathname, JSON.parse(String(options.body)), state.checks.length]);
      return Response.json({ [field]: [{ name: "Alpha" }, { name: "Beta" }], debug: "omit" });
    });
    const result = await tool.execute(tool.inputSchema.parse({ ...input, maxResults: 1 }), ctx);
    assert.deepEqual(requests, [[`/v1/${name}/search`, { ...body, max_results: 1 }, 1]]);
    assert.deepEqual(result, { status: "ok", results: [{ name: "Alpha" }], truncated: true });
    assert.equal(state.checks[0].cents, 1);
    assert.equal(state.checks[0].turn.turnId, "turn_0");
    assert.equal(state.charges.length, 1);
    const charge = state.charges[0];
    assert.equal(charge.source, "web_search");
    assert.equal(charge.userId, "user1");
    assert.equal(charge.costMicros, 5000);
    assert.equal(charge.metadata.provider, "parallel");
    assert.equal(charge.metadata.tool, ctx.toolName);
    assert.ok(!("query" in charge.metadata));
    assert.deepEqual(state.releases, ["tool:s1:call_0"]);
  });
}

test("bad filters, missing configuration and rejected spend never call the provider", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", assert.fail);
  const ctx = context("search_flights");
  assert.equal(flights.inputSchema.safeParse({ ...route, departDate: "2027-02-30" }).success, false);
  assert.equal((await flights.execute({ ...route, returnDate: "2026-01-01" }, ctx)).status, "error");
  assert.equal((await hotels.execute({ ...stay, checkOut: stay.checkIn }, ctx)).status, "error");
  assert.equal((await shopping.execute({ query: "x", minPrice: 5, maxPrice: 2 }, ctx)).status, "error");
  delete process.env.PARALLEL_API_KEY;
  assert.equal((await flights.execute(route, ctx)).status, "fallback_to_web_search");
  assert.deepEqual(state.checks, []);
  process.env.PARALLEL_API_KEY = "test-only";
  state.blocked = true;
  assert.equal((await flights.execute(route, ctx)).status, "blocked");
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(state.charges, []);
  assert.deepEqual(state.releases, []);
});

test("replay keys are stable within a session; provider pricing wins even on an empty search", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ results: [], cost_usd: 0.00325 }));
  for (const sessionId of ["a", "a", "b"]) {
    await flights.execute(route, context("search_flights", sessionId));
  }
  const [a, replay, b] = state.charges;
  assert.equal(a.costMicros, 3250);
  assert.equal(a.idempotencyKey, replay.idempotencyKey);
  assert.notEqual(a.idempotencyKey, b.idempotencyKey);
  assert.equal(gatewayCostUsd({ gateway: { cost: "0.0085" } }), 0.0085);
  assert.equal(gatewayCostUsd({ gateway: { cost: "unavailable" } }), undefined);
});

test("provider, cancellation and ledger failures all release; only a provider failure suggests fallback", async (t) => {
  const ctx = context("search_flights");
  const controller = new AbortController();
  let attempt = 0;
  t.mock.method(globalThis, "fetch", async () => {
    attempt++;
    if (attempt === 1) return Response.json({ error: "not available" }, { status: 503 });
    if (attempt === 2) {
      controller.abort();
      throw controller.signal.reason;
    }
    return Response.json({ results: [{ fare: 420 }] });
  });
  assert.equal((await flights.execute(route, ctx)).status, "fallback_to_web_search");
  await assert.rejects(flights.execute(route, { ...ctx, abortSignal: controller.signal }), { name: "AbortError" });
  state.failRecord = true;
  await assert.rejects(flights.execute(route, ctx), /ledger unavailable/);
  assert.deepEqual(state.charges, []);
  assert.equal(state.releases.length, 3);
});

test("unmetered installs skip the ledger, and oversized rows cannot drown out usable results", async (t) => {
  state.enabled = false;
  t.mock.method(globalThis, "fetch", async () => Response.json({ results: [{ text: "x".repeat(20_000) }, { fare: 310 }] }));
  const result = await flights.execute(route, context("search_flights"));
  assert.deepEqual(result, { status: "ok", results: [{ fare: 310 }], truncated: true });
  assert.deepEqual(state.checks, []);
  assert.deepEqual(state.charges, []);
  assert.deepEqual(state.releases, []);
});

test("weather uses observed conditions and reports a failed lookup rather than canned sunshine", async (t) => {
  const responses = [
    { results: [{ name: "Kyoto", latitude: 35, longitude: 135 }] },
    { current: { temperature_2m: 10, weather_code: 63 } },
    { results: [] },
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json(responses.shift()));
  const result = await weather.execute({ city: "Kyoto" });
  assert.equal(result.condition, "Rain");
  assert.equal(result.temperatureF, 50);
  assert.equal((await weather.execute({ city: "Unknown" })).ok, false);
});

test("raster and vector costs settle before storage or format failures", async () => {
  const ctx = { ...context("generate_image"), getSandbox: async () => ({ writeBinaryFile: async () => {} }) };
  const raster = await image.execute({ prompt: "test" }, ctx);
  assert.match(raster.error, /storage failed/);
  assert.equal(state.checks[0].cents, 1);
  assert.equal(state.charges[0].costMicros, 12_000);
  const vector = await svg.execute({ prompt: "test", maxOutputTokens: 1000 }, context("generate_svg", "s2"));
  assert.equal(vector.success, false);
  assert.equal(state.checks[1].cents, 2);
  assert.equal(state.charges[1].costMicros, 4_400);
  assert.deepEqual(state.releases, ["tool:s1:call_0", "tool:s2:call_0"]);
});

test("Exa polling reuses provider run identity; failed starts release their reservation", async (t) => {
  const prior = process.env.EXA_API_KEY;
  process.env.EXA_API_KEY = "test-only";
  t.after(() => {
    if (prior === undefined) delete process.env.EXA_API_KEY;
    else process.env.EXA_API_KEY = prior;
  });
  let attempt = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (++attempt === 3) return Response.json({}, { status: 503 });
    return Response.json({ id: "run_abc", status: "completed", costDollars: { total: 0.03 } });
  });
  const ctx = context("exa_agent_run");
  await exa.execute({ query: "test", effort: "medium" }, ctx);
  await exa.execute({ query: "test", runId: "run_abc" }, { ...ctx, callId: "call_1" });
  assert.equal(state.checks.length, 1);
  assert.equal(state.checks[0].cents, 10);
  assert.equal(state.charges[0].costMicros, 30_000);
  assert.equal(state.charges[0].idempotencyKey, state.charges[1].idempotencyKey);
  await assert.rejects(exa.execute({ query: "test" }, { ...ctx, callId: "call_2" }), /503/);
  assert.deepEqual(state.releases, ["tool:s1:call_0", "tool:s1:call_2"]);
});
