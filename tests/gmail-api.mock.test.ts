import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, beforeEach, test } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixturePath = join(root, "evals/mail/fixtures/inbox.json");

const previousMock = process.env.GMAIL_MOCK;
process.env.GMAIL_MOCK = "1";

const {
  createGmailDraft,
  getGmailMailboxStats,
  getGmailMessage,
  getGmailProfileEmail,
  getGmailThread,
  searchGmailThreads,
} = await import("../lib/agent/gmail-api.ts");
const {
  GMAIL_MOCK_EMAIL,
  GMAIL_MOCK_TOKEN,
  getGmailMockStore,
  loadGmailMockFixture,
  mockGmailRequest,
  resetGmailMockStore,
} = await import("../lib/agent/gmail-mock.ts");

async function reloadFixture(): Promise<void> {
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  resetGmailMockStore();
  loadGmailMockFixture(fixture);
}

beforeEach(async () => {
  await reloadFixture();
});

after(() => {
  resetGmailMockStore();
  if (previousMock === undefined) delete process.env.GMAIL_MOCK;
  else process.env.GMAIL_MOCK = previousMock;
});

test("mock profile is test@tonicagentic.com", async () => {
  const email = await getGmailProfileEmail(GMAIL_MOCK_TOKEN);
  assert.equal(email, GMAIL_MOCK_EMAIL);
});

test("search finds the Acme invoice by query", async () => {
  const result = await searchGmailThreads(GMAIL_MOCK_TOKEN, {
    query: "invoice from:billing@acme.test",
  });
  assert.ok(result.threads.length >= 1);
  const hit = result.threads.find((thread) => thread.id === "thread_invoice_4821");
  assert.ok(hit);
  assert.match(hit.messages?.[0]?.subject ?? "", /Invoice #4821/);
});

test("mailbox stats return unread message and thread counts", async () => {
  const stats = await getGmailMailboxStats(GMAIL_MOCK_TOKEN);
  assert.equal(typeof stats.mailboxUnreadMessages, "number");
  assert.equal(typeof stats.mailboxUnreadThreads, "number");
  assert.ok((stats.mailboxUnreadMessages ?? 0) >= (stats.mailboxUnreadThreads ?? 0));
});

test("get thread returns body text for reply-worthy mail", async () => {
  const thread = await getGmailThread(
    GMAIL_MOCK_TOKEN,
    "thread_reply_sched",
    "full",
  );
  assert.equal(thread.id, "thread_reply_sched");
  assert.match(thread.messages[0]?.bodyText ?? "", /Friday at 2pm/);
});

test("get thread caps message count and body size with truncation metadata", async () => {
  const store = getGmailMockStore();
  assert.ok(store);
  store?.threads.push({
    id: "thread_big",
    snippet: "very long thread",
    messages: Array.from({ length: 30 }, (_, index) => ({
      id: `msg_big_${index}`,
      threadId: "thread_big",
      labelIds: ["INBOX"],
      from: "big@test.dev",
      subject: `message ${index}`,
      bodyText: "A".repeat(9_000),
    })),
  });

  const thread = await getGmailThread(GMAIL_MOCK_TOKEN, "thread_big", "full");
  assert.equal(thread.messages.length, 25);
  assert.equal(thread.messages[0]?.bodyText?.length, 6_000);
  assert.deepEqual(thread.truncated, { messages: true, bodyText: true });
});

test("get message returns fixture invoice", async () => {
  const message = await getGmailMessage(GMAIL_MOCK_TOKEN, "msg_invoice_4821");
  assert.equal(message.subject, "Invoice #4821 for March");
  assert.equal(message.from, "billing@acme.test");
});

test("create draft stores in mock inbox", async () => {
  const draft = await createGmailDraft(GMAIL_MOCK_TOKEN, {
    to: "jordan@partner.test",
    subject: "Re: Reschedule Thursday sync?",
    body: "Friday 2pm works for me.",
    threadId: "thread_reply_sched",
  });
  assert.ok(draft.id.startsWith("draft_"));
  const store = getGmailMockStore();
  assert.ok(store?.drafts.some((row) => row.id === draft.id));
});

test("batch archive removes INBOX on noise thread", () => {
  mockGmailRequest("users/me/threads/thread_noise_digest/modify", {
    method: "POST",
    body: JSON.stringify({ removeLabelIds: ["INBOX"] }),
  });
  const store = getGmailMockStore();
  const thread = store?.threads.find((row) => row.id === "thread_noise_digest");
  assert.ok(thread);
  assert.equal(thread.messages[0]?.labelIds.includes("INBOX"), false);
});

test("batch unarchive adds INBOX back to a thread", () => {
  mockGmailRequest("users/me/threads/thread_noise_digest/modify", {
    method: "POST",
    body: JSON.stringify({ removeLabelIds: ["INBOX"] }),
  });
  mockGmailRequest("users/me/threads/thread_noise_digest/modify", {
    method: "POST",
    body: JSON.stringify({ addLabelIds: ["INBOX"] }),
  });
  const store = getGmailMockStore();
  const thread = store?.threads.find((row) => row.id === "thread_noise_digest");
  assert.ok(thread);
  assert.equal(thread.messages[0]?.labelIds.includes("INBOX"), true);
});

test("batch mark_unread adds UNREAD label", () => {
  mockGmailRequest("users/me/threads/thread_noise_digest/modify", {
    method: "POST",
    body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
  });
  mockGmailRequest("users/me/threads/thread_noise_digest/modify", {
    method: "POST",
    body: JSON.stringify({ addLabelIds: ["UNREAD"] }),
  });
  const store = getGmailMockStore();
  const thread = store?.threads.find((row) => row.id === "thread_noise_digest");
  assert.ok(thread);
  assert.equal(thread.messages[0]?.labelIds.includes("UNREAD"), true);
});
