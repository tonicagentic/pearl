import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  getAiTraceSessionOwner,
  getDiagnosticsSettings,
  hasAiTraceConsent,
  setDiagnosticsChatExcluded,
  updateDiagnosticsSettings,
} from "../lib/diagnostics/settings-store.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("AI trace consent defaults off, is independent, and survives other settings changes", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async (t) => {
  const pool = await chatPostgres(t);
  await pool.query(`create table "user" (id text primary key);
    insert into "user" values ('existing'), ('new-user');
    create table chat (user_id text, eve_session jsonb);
    insert into chat values
      ('existing', '{"sessionId":"bound","_pearlServerBound":true}'),
      ('existing', '{"sessionId":"legacy","_pearlServerBound":false}'),
      ('existing', '{"sessionId":"ambiguous","_pearlServerBound":true}'),
      ('new-user', '{"sessionId":"ambiguous","_pearlServerBound":true}');`);
  assert.equal(await getAiTraceSessionOwner("bound"), "existing");
  assert.equal(await getAiTraceSessionOwner("legacy"), undefined);
  assert.equal(await getAiTraceSessionOwner("ambiguous"), undefined);
  assert.equal(await hasAiTraceConsent("existing"), false);
  const migration = await readFile(
    new URL("../lib/db/migrations/0109_ai_trace_consent.sql", import.meta.url), "utf8",
  );
  await pool.query(migration);
  assert.equal((await getDiagnosticsSettings("new-user")).shareAiTraces, false);

  await updateDiagnosticsSettings("existing", {
    shareDiagnostics: true, includeConversationContent: true,
  });
  assert.equal(await hasAiTraceConsent("existing"), false);
  await Promise.all([
    updateDiagnosticsSettings("existing", { shareAiTraces: true }),
    updateDiagnosticsSettings("existing", { privateDailyReview: true }),
    setDiagnosticsChatExcluded("existing", "excluded-chat", true),
  ]);
  assert.deepEqual(await getDiagnosticsSettings("existing"), {
    shareDiagnostics: true,
    includeConversationContent: true,
    shareAiTraces: true,
    privateDailyReview: true,
    excludedChatIds: ["excluded-chat"],
  });
  await updateDiagnosticsSettings("existing", { shareDiagnostics: false });
  assert.equal((await getDiagnosticsSettings("existing")).includeConversationContent, false);
  assert.equal(await hasAiTraceConsent("existing"), true);
  await updateDiagnosticsSettings("existing", { shareAiTraces: false });
  assert.equal(await hasAiTraceConsent("existing"), false);
  assert.equal(await hasAiTraceConsent("new-user"), false);
});
