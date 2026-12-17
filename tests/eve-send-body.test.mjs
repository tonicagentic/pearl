import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionStore } from "eve/client";

/**
 * Eve rejects unknown client fields (`history`). Continuity comes from
 * session / inbox + clientContext.eveChatId — never a client history body.
 */

function parseBody(init) {
  const raw = init?.body;
  assert.equal(typeof raw, "string", "POST body must be JSON string");
  return JSON.parse(raw);
}

test("create session POST omits history and keeps eveChatId", async () => {
  const originalFetch = globalThis.fetch;
  /** @type {{ url: string, body: Record<string, unknown> }[]} */
  const posts = [];

  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();

    if (url.includes("/eve/v1/session") && method === "POST") {
      const body = parseBody(init);
      posts.push({ url, body });
      return new Response(
        JSON.stringify({
          sessionId: "sess_new",
          deliveryId: "del_1",
          inbox: "inbox_1",
        }),
        {
          status: 202,
          headers: {
            "content-type": "application/json",
            "x-eve-session-id": "sess_new",
          },
        },
      );
    }

    // Stream follow would hang — refuse so send fails after the POST.
    return new Response("not found", { status: 404 });
  };

  try {
    const store = new SessionStore({ baseUrl: "http://127.0.0.1:9" });
    try {
      await store.send({
        message: "hello",
        clientContext: { eveChatId: "chat_abc" },
        // @ts-expect-error — deliberate stray field the allowlist must drop
        history: [{ role: "user", text: "prior" }],
      });
    } catch {
      // Stream 404 is expected; we only care about the create POST body.
    } finally {
      store.newSession();
    }

    assert.equal(posts.length, 1, "exactly one create POST");
    assert.match(posts[0].url, /\/eve\/v1\/session$/);
    assert.equal("history" in posts[0].body, false, "history must not be sent");
    assert.deepEqual(posts[0].body.clientContext, { eveChatId: "chat_abc" });
    assert.equal(posts[0].body.message, "hello");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("continuation send POST includes inbox and omits history", async () => {
  const originalFetch = globalThis.fetch;
  /** @type {{ url: string, body: Record<string, unknown> }[]} */
  const posts = [];

  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();

    if (url.includes("/eve/v1/session") && method === "POST") {
      const body = parseBody(init);
      posts.push({ url, body });
      return new Response(
        JSON.stringify({
          sessionId: "sess_live",
          deliveryId: "del_2",
          inbox: "inbox_2",
        }),
        {
          status: 202,
          headers: {
            "content-type": "application/json",
            "x-eve-session-id": "sess_live",
          },
        },
      );
    }

    return new Response("not found", { status: 404 });
  };

  try {
    const store = new SessionStore({
      baseUrl: "http://127.0.0.1:9",
      initialSession: {
        sessionId: "sess_live",
        streamIndex: 4,
        inbox: "inbox_prior",
      },
    });

    try {
      await store.send({
        message: "follow up",
        clientContext: { eveChatId: "chat_xyz" },
        history: [{ role: "assistant", text: "quick reply" }],
      });
    } catch {
      // Stream 404 expected.
    } finally {
      store.newSession();
    }

    assert.equal(posts.length, 1, "exactly one continuation POST");
    assert.match(posts[0].url, /\/eve\/v1\/session\/sess_live$/);
    assert.equal("history" in posts[0].body, false, "history must not be sent");
    assert.equal(posts[0].body.inbox, "inbox_prior");
    assert.deepEqual(posts[0].body.clientContext, { eveChatId: "chat_xyz" });
    assert.equal(posts[0].body.message, "follow up");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
