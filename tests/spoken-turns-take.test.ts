import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { spokenTurnsFromRow } from "../lib/chat/spoken-turns.ts";

const queriesPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../lib/db/queries.ts",
);

test("spokenTurnsFromRow returns [] for missing or non-array rows", () => {
  assert.deepEqual(spokenTurnsFromRow(undefined), []);
  assert.deepEqual(spokenTurnsFromRow({ spokenTurns: null }), []);
  assert.deepEqual(spokenTurnsFromRow({ spokenTurns: {} }), []);
  assert.deepEqual(spokenTurnsFromRow({ spokenTurns: "nope" }), []);
});

test("spokenTurnsFromRow keeps a typed spoken-turn list", () => {
  const turns = [
    { id: "live:c:0", role: "user" as const, text: "hi" },
    { id: "live:c:1", role: "assistant" as const, text: "hello" },
  ];
  assert.deepEqual(spokenTurnsFromRow({ spokenTurns: turns }), turns);
});

test("voice saves return stored recording IDs and omit already imported lines", async (t) => {
  const stub = `data:text/javascript,${encodeURIComponent(`
    export const NextResponse = Response;
    export const getSetupStatus = () => ({ appReady: true, storageMode: "database" });
    export const getServerViewer = () => ({ id: "viewer" });
    export const persistSpokenTurnsForUser = ({ chatId, userId, turns }) => {
      if (chatId !== "c" || userId !== "viewer") return null;
      if (turns[0].text === "imported") return [];
      return turns.map(turn => ({ ...turn, id: turn.id + ":call:second" }));
    };
  `)}`;
  const mocked = new Set(["next/server", "@/lib/setup", "@/lib/session", "@/lib/db/queries"]);
  const hooks = registerHooks({
    resolve(name, context, next) {
      return mocked.has(name) ? { shortCircuit: true, url: stub } : next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { PUT } = await import("../app/api/chats/[id]/spoken-turns/route.ts");
  const save = (text: string, id = "c") => PUT(new Request("https://test.invalid", {
    method: "PUT", body: JSON.stringify({ turns: [{ role: "pearl", text }] }),
  }), { params: Promise.resolve({ id }) });
  assert.deepEqual(await (await save("second")).json(), {
    spokenTurns: [{ id: "live:c:0:call:second", role: "assistant", text: "second" }],
  });
  assert.deepEqual(await (await save("imported")).json(), { spokenTurns: [] });
  assert.equal((await save("second", "missing")).status, 404);
});

test("takeSpokenTurnsForUser does not use db.transaction (neon-http)", () => {
  const source = readFileSync(queriesPath, "utf8");
  const start = source.indexOf("export async function takeSpokenTurnsForUser");
  assert.ok(start >= 0, "takeSpokenTurnsForUser should be defined");
  const nextExport = source.indexOf("\nexport ", start + 1);
  const body = source.slice(start, nextExport === -1 ? undefined : nextExport);
  assert.equal(
    body.includes(".transaction("),
    false,
    "neon-http cannot run transactions; select then clear instead",
  );
  assert.match(body, /spokenTurnsFromRow/);
});
