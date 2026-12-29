import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

test("desktop inference requires a signed-in account and an allowlisted model", async (t) => {
  const sources: Record<string, string> = {
    "@/lib/setup": `export const getSetupStatus = () => ({ appReady: true, authMode: "email", storageMode: "database" })`,
    "@/lib/session": `export const getServerViewer = (_, headers) => {
      const token = headers.get("authorization");
      if (token === "Bearer a") return { id: "a" };
      return token === "Bearer anonymous" ? { id: "guest", isAnonymous: true } : null;
    }`,
    "@/lib/billing/ledger": `
      export const assertCanSpend = async () => ({ ok: true, reservationId: "noop" });
      export const recordUsage = async () => ({ inserted: true, id: "u" });
      export const releaseReservation = async () => {};
    `,
    "@/lib/rate-limit": `
      export class RateLimitError extends Error { retryAfter = 1 }
      export const enforceRateLimit = async () => {};
    `,
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (Object.hasOwn(sources, name)) {
        return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(sources[name]!)}` };
      }
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());

  const previous = process.env.AI_GATEWAY_API_KEY;
  process.env.AI_GATEWAY_API_KEY = "gateway-test";
  t.after(() => {
    if (previous === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = previous;
  });

  const originalFetch = globalThis.fetch;
  let forwarded: { url: string; body: { model?: string } } | undefined;
  globalThis.fetch = (async (input, init) => {
    forwarded = { url: String(input), body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}\n\ndata: [DONE]\n\n", {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  const { POST } = await import("../app/api/desktop-inference/chat/completions/route.ts");
  const request = (account?: string, model = "gpt-6.2-sol") =>
    new Request("http://localhost/api/desktop-inference/chat/completions", {
      method: "POST",
      headers: {
        ...(account ? { authorization: `Bearer ${account}` } : {}),
        "content-type": "application/json",
        "x-pearl-model": model,
      },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], stream: true }),
    });

  assert.equal((await POST(request())).status, 401);
  assert.equal((await POST(request("anonymous"))).status, 401);
  assert.equal((await POST(request("a", "not-a-model"))).status, 400);

  const ok = await POST(request("a"));
  assert.equal(ok.status, 200);
  assert.equal(forwarded?.url, "https://ai-gateway.vercel.sh/v1/chat/completions");
  assert.equal(forwarded?.body.model, "openai/gpt-6.2-sol");
  assert.match(await ok.text(), /hi/);
});
