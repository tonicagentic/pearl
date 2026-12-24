/**
 * In-memory Gmail fixture store for GMAIL_MOCK=1 (dev/eval only).
 * Serves search / get / draft / modify without Connect or Google OAuth.
 *
 * The store is process-local. Evals seed mail_account in the DB (shared) and
 * set GMAIL_MOCK=1 so the agent process lazy-loads the fixture JSON from disk.
 */

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEMO_FIXTURE_TOKEN_PREFIX,
  fixtureFromDemoToken,
} from "@/lib/demo/integration-fixtures";

export const GMAIL_MOCK_TOKEN = "gmail-mock-token";
export const GMAIL_MOCK_EMAIL = "test@tonicagentic.com";

export type GmailMockMessage = {
  readonly id: string;
  readonly threadId: string;
  readonly snippet?: string;
  readonly labelIds: string[];
  readonly from?: string;
  readonly to?: string;
  readonly subject?: string;
  readonly date?: string;
  readonly bodyText?: string;
};

export type GmailMockThread = {
  readonly id: string;
  readonly snippet?: string;
  readonly historyId?: string;
  messages: GmailMockMessage[];
};

export type GmailMockDraft = {
  readonly id: string;
  readonly messageId: string;
  readonly threadId?: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
};

export type GmailMockInbox = {
  readonly emailAddress: string;
  readonly labels: readonly {
    readonly id: string;
    readonly name: string;
    readonly type?: string;
  }[];
  threads: GmailMockThread[];
  drafts: GmailMockDraft[];
};

type FixtureMessage = {
  readonly id: string;
  readonly threadId: string;
  readonly snippet?: string;
  readonly labelIds?: readonly string[];
  readonly from?: string;
  readonly to?: string;
  readonly subject?: string;
  readonly date?: string;
  readonly bodyText?: string;
};

type FixtureThread = {
  readonly id: string;
  readonly snippet?: string;
  readonly historyId?: string;
  readonly messages: readonly FixtureMessage[];
};

export type GmailMockFixtureFile = {
  readonly emailAddress: string;
  readonly labels?: readonly {
    readonly id: string;
    readonly name: string;
    readonly type?: string;
  }[];
  readonly threads: readonly FixtureThread[];
};

let store: GmailMockInbox | null = null;
const demoStores = new Map<string, GmailMockInbox>();

/** True only when GMAIL_MOCK=1 and not a production Vercel deploy. */
export function isGmailMockEnabled(): boolean {
  return (
    process.env.GMAIL_MOCK === "1" && process.env.VERCEL_ENV !== "production"
  );
}

function defaultFixturePath(): string {
  const fromEnv = process.env.GMAIL_MOCK_FIXTURE?.trim();
  if (fromEnv) return fromEnv;
  // Prefer cwd (Next / eve / unit tests run from repo root). Fall back to
  // the source-relative path when import.meta.url still points at lib/agent.
  const candidates = [
    join(process.cwd(), "evals/mail/fixtures/inbox.json"),
    join(dirname(fileURLToPath(import.meta.url)), "../../evals/mail/fixtures/inbox.json"),
  ];
  for (const path of candidates) {
    if (existsSync(path)) return path;
  }
  return candidates[0]!;
}

export function resetGmailMockStore(): void {
  store = null;
}

export function getGmailMockStore(): GmailMockInbox | null {
  return store;
}

export function loadGmailMockFixture(fixture: GmailMockFixtureFile): GmailMockInbox {
  const inbox: GmailMockInbox = {
    emailAddress: fixture.emailAddress,
    labels: fixture.labels ?? [
      { id: "INBOX", name: "INBOX", type: "system" },
      { id: "UNREAD", name: "UNREAD", type: "system" },
      { id: "DRAFT", name: "DRAFT", type: "system" },
    ],
    threads: fixture.threads.map((thread) => ({
      id: thread.id,
      snippet: thread.snippet,
      historyId: thread.historyId ?? "1",
      messages: thread.messages.map((message) => ({
        id: message.id,
        threadId: message.threadId,
        snippet: message.snippet,
        labelIds: [...(message.labelIds ?? ["INBOX"])],
        from: message.from,
        to: message.to,
        subject: message.subject,
        date: message.date,
        bodyText: message.bodyText,
      })),
    })),
    drafts: [],
  };
  store = inbox;
  return inbox;
}

/** Load fixture JSON from disk (used by agent process under GMAIL_MOCK=1). */
export function loadGmailMockFixtureFromDisk(path = defaultFixturePath()): GmailMockInbox {
  if (!existsSync(path)) {
    throw new Error(`Gmail mock fixture not found at ${path}`);
  }
  const fixture = JSON.parse(readFileSync(path, "utf8")) as GmailMockFixtureFile;
  return loadGmailMockFixture(fixture);
}

function demoStore(token: string): GmailMockInbox | null {
  const fixture = fixtureFromDemoToken(token);
  if (!fixture) return null;
  const existing = demoStores.get(fixture.id);
  if (existing) return existing;
  const inbox = loadGmailMockFixture({
    emailAddress:
      fixture.integrations.find((integration) => integration.id === "gmail")
        ?.accountLabel ?? fixture.identity.email,
    threads: fixture.mailThreads.map((thread) => ({
      id: thread.id,
      snippet: thread.snippet,
      messages: [
        {
          id: `${thread.id}-message`,
          threadId: thread.id,
          snippet: thread.snippet,
          labelIds: thread.unread ? ["INBOX", "UNREAD"] : ["INBOX"],
          from: thread.from,
          to: fixture.identity.email,
          subject: thread.subject,
          date: thread.date,
          bodyText: thread.body,
        },
      ],
    })),
  });
  demoStores.set(fixture.id, inbox);
  return inbox;
}

function requireStore(token?: string): GmailMockInbox {
  if (token?.startsWith(DEMO_FIXTURE_TOKEN_PREFIX)) {
    const demo = demoStore(token);
    if (demo) return demo;
  }
  if (!store) {
    if (isGmailMockEnabled()) {
      return loadGmailMockFixtureFromDisk();
    }
    throw new Error(
      "Gmail mock store is empty. Call loadGmailMockFixture / seedMockMailbox first.",
    );
  }
  return store;
}

function labelRows(inbox: GmailMockInbox): Array<{
  readonly id: string;
  readonly name: string;
  readonly type?: string;
  readonly messagesTotal: number;
  readonly messagesUnread: number;
  readonly threadsTotal: number;
  readonly threadsUnread: number;
}> {
  const messageTotals = new Map<string, number>();
  const messageUnread = new Map<string, number>();
  const threadTotals = new Map<string, number>();
  const threadUnread = new Map<string, number>();

  for (const thread of inbox.threads) {
    const labelsInThread = new Set<string>();
    const unreadLabelsInThread = new Set<string>();
    for (const message of thread.messages) {
      const labels = message.labelIds ?? [];
      const isUnread = labels.includes("UNREAD");
      for (const label of labels) {
        messageTotals.set(label, (messageTotals.get(label) ?? 0) + 1);
        labelsInThread.add(label);
        if (isUnread) {
          messageUnread.set(label, (messageUnread.get(label) ?? 0) + 1);
          unreadLabelsInThread.add(label);
        }
      }
    }
    for (const label of labelsInThread) {
      threadTotals.set(label, (threadTotals.get(label) ?? 0) + 1);
    }
    for (const label of unreadLabelsInThread) {
      threadUnread.set(label, (threadUnread.get(label) ?? 0) + 1);
    }
  }

  return inbox.labels.map((label) => ({
    id: label.id,
    name: label.name,
    type: label.type,
    messagesTotal: messageTotals.get(label.id) ?? 0,
    messagesUnread: messageUnread.get(label.id) ?? 0,
    threadsTotal: threadTotals.get(label.id) ?? 0,
    threadsUnread: threadUnread.get(label.id) ?? 0,
  }));
}

function headersFor(message: GmailMockMessage): { name: string; value: string }[] {
  const headers: { name: string; value: string }[] = [];
  if (message.from) headers.push({ name: "From", value: message.from });
  if (message.to) headers.push({ name: "To", value: message.to });
  if (message.subject) headers.push({ name: "Subject", value: message.subject });
  if (message.date) headers.push({ name: "Date", value: message.date });
  return headers;
}

function encodeBody(text: string | undefined): string | undefined {
  if (!text) return undefined;
  return Buffer.from(text, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function messagePayload(message: GmailMockMessage, format: "full" | "metadata") {
  return {
    headers: headersFor(message),
    ...(format === "full"
      ? {
          mimeType: "text/plain",
          body: { data: encodeBody(message.bodyText ?? message.snippet ?? "") },
        }
      : {}),
  };
}

function threadMatchesQuery(thread: GmailMockThread, query: string | null): boolean {
  if (!query?.trim()) return true;
  const q = query.trim().toLowerCase();
  const haystack = thread.messages
    .map((m) =>
      [m.from, m.to, m.subject, m.snippet, m.bodyText, ...(m.labelIds ?? [])]
        .filter(Boolean)
        .join(" "),
    )
    .join(" ")
    .toLowerCase();

  // Gmail-ish tokens used in evals / agent prompts.
  if (q.includes("is:unread")) {
    const unread = thread.messages.some((m) => m.labelIds.includes("UNREAD"));
    if (!unread) return false;
  }
  if (q.includes("is:inbox") || q.includes("in:inbox")) {
    const inbox = thread.messages.some((m) => m.labelIds.includes("INBOX"));
    if (!inbox) return false;
  }
  const fromMatch = q.match(/from:([^\s]+)/);
  if (fromMatch?.[1] && !haystack.includes(fromMatch[1].toLowerCase())) {
    return false;
  }
  const subjectMatch = q.match(/subject:([^\s]+)/);
  if (subjectMatch?.[1] && !haystack.includes(subjectMatch[1].toLowerCase())) {
    return false;
  }
  // Free-text tokens (drop operators).
  const free = q
    .replace(/\bis:\w+/g, "")
    .replace(/\bin:\w+/g, "")
    .replace(/\bfrom:\S+/g, "")
    .replace(/\bsubject:\S+/g, "")
    .trim();
  if (free && !haystack.includes(free)) return false;
  return true;
}

function parsePath(path: string): { pathname: string; search: URLSearchParams } {
  const [pathname = path, query = ""] = path.split("?");
  return { pathname, search: new URLSearchParams(query) };
}

function decodeRawMessage(raw: string): {
  to: string;
  subject: string;
  body: string;
} {
  const decoded = Buffer.from(
    raw.replace(/-/g, "+").replace(/_/g, "/"),
    "base64",
  ).toString("utf8");
  const [headerBlock = "", ...rest] = decoded.split("\r\n\r\n");
  const body = rest.join("\r\n\r\n");
  let to = "";
  let subject = "";
  for (const line of headerBlock.split("\r\n")) {
    const lower = line.toLowerCase();
    if (lower.startsWith("to:")) to = line.slice(3).trim();
    if (lower.startsWith("subject:")) subject = line.slice(8).trim();
  }
  return { to, subject, body };
}

/**
 * Handle a Gmail REST path under users/me/… (no host). Returns JSON body
 * or throws with a status-like Error message for missing resources.
 */
export function mockGmailRequest(
  path: string,
  init?: RequestInit,
  token?: string,
): unknown {
  const inbox = requireStore(token);
  const method = (init?.method ?? "GET").toUpperCase();
  const { pathname, search } = parsePath(path);

  if (pathname === "users/me/profile") {
    return { emailAddress: inbox.emailAddress };
  }

  if (pathname === "users/me/labels") {
    return { labels: labelRows(inbox) };
  }

  if (pathname === "users/me/threads" && method === "GET") {
    const query = search.get("q");
    const maxResults = Math.min(
      Number(search.get("maxResults") ?? "20") || 20,
      50,
    );
    const matched = inbox.threads.filter((thread) =>
      threadMatchesQuery(thread, query),
    );
    return {
      threads: matched.slice(0, maxResults).map((thread) => ({
        id: thread.id,
        snippet: thread.snippet,
        historyId: thread.historyId,
      })),
      resultSizeEstimate: matched.length,
    };
  }

  const threadMatch = pathname.match(/^users\/me\/threads\/([^/]+)(?:\/(modify))?$/);
  if (threadMatch) {
    const threadId = decodeURIComponent(threadMatch[1] ?? "");
    const thread = inbox.threads.find((row) => row.id === threadId);
    if (!thread) {
      throw new Error(`Gmail GET ${path} → 404: thread not found`);
    }
    if (threadMatch[2] === "modify" && method === "POST") {
      const body = init?.body
        ? (JSON.parse(String(init.body)) as {
            addLabelIds?: string[];
            removeLabelIds?: string[];
          })
        : {};
      for (const message of thread.messages) {
        const next = new Set(message.labelIds);
        for (const id of body.removeLabelIds ?? []) next.delete(id);
        for (const id of body.addLabelIds ?? []) next.add(id);
        message.labelIds.splice(0, message.labelIds.length, ...next);
      }
      return { id: thread.id };
    }
    const format = search.get("format") === "metadata" ? "metadata" : "full";
    return {
      id: thread.id,
      snippet: thread.snippet,
      historyId: thread.historyId,
      messages: thread.messages.map((message) => ({
        id: message.id,
        threadId: message.threadId,
        snippet: message.snippet,
        labelIds: message.labelIds,
        payload: messagePayload(message, format),
      })),
    };
  }

  const messageMatch = pathname.match(/^users\/me\/messages\/([^/]+)$/);
  if (messageMatch && method === "GET") {
    const messageId = decodeURIComponent(messageMatch[1] ?? "");
    for (const thread of inbox.threads) {
      const message = thread.messages.find((row) => row.id === messageId);
      if (message) {
        return {
          id: message.id,
          threadId: message.threadId,
          snippet: message.snippet,
          labelIds: message.labelIds,
          payload: messagePayload(message, "full"),
        };
      }
    }
    // Draft-created messages live only on drafts until opened as threads.
    const draft = inbox.drafts.find((row) => row.messageId === messageId);
    if (draft) {
      return {
        id: draft.messageId,
        threadId: draft.threadId ?? draft.messageId,
        snippet: draft.body.slice(0, 100),
        labelIds: ["DRAFT"],
        payload: {
          headers: [
            { name: "To", value: draft.to },
            { name: "Subject", value: draft.subject },
          ],
          mimeType: "text/plain",
          body: { data: encodeBody(draft.body) },
        },
      };
    }
    throw new Error(`Gmail GET ${path} → 404: message not found`);
  }

  if (pathname === "users/me/drafts" && method === "GET") {
    const maxResults = Math.min(
      Number(search.get("maxResults") ?? "20") || 20,
      50,
    );
    return {
      drafts: inbox.drafts.slice(0, maxResults).map((draft) => ({
        id: draft.id,
        message: { id: draft.messageId, threadId: draft.threadId },
      })),
    };
  }

  if (pathname === "users/me/drafts" && method === "POST") {
    const body = init?.body
      ? (JSON.parse(String(init.body)) as {
          message?: { raw?: string; threadId?: string };
        })
      : {};
    const raw = body.message?.raw ?? "";
    const parsed = decodeRawMessage(raw);
    const draft: GmailMockDraft = {
      id: `draft_${randomUUID().slice(0, 8)}`,
      messageId: `msg_draft_${randomUUID().slice(0, 8)}`,
      threadId: body.message?.threadId,
      to: parsed.to,
      subject: parsed.subject,
      body: parsed.body,
    };
    inbox.drafts.push(draft);
    return { id: draft.id, message: { id: draft.messageId } };
  }

  throw new Error(`Gmail ${method} ${path} → 404: unsupported mock path`);
}
