import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { requireQuoteText } from "../../lib/library/quote-text";
import { authedJson, authedVoid, HttpError } from "./http";
import { enqueueAction, queuedActions, registerAction } from "./offline/actions";
import { currentStore, getLocal, hasStore, listLocal, putLocal, removeLocal, transaction } from "./offline/store";

export type QuoteDto = {
  readonly id: string;
  readonly text: string;
  readonly chatId: string | null;
  readonly chatTitle: string | null;
  readonly messageId: string | null;
  readonly createdAt: string;
};

const key = (id: string) => `quote:${id}`;

function writeQuote(quote: QuoteDto) {
  putLocal(key(quote.id), quote, `${quote.chatTitle ?? ""} ${quote.text}`);
}

export function localQuotes(chatId?: string | null): readonly QuoteDto[] {
  return listLocal<QuoteDto>("quote:").map(({ value }) => value)
    .filter((row) => !chatId || row.chatId === chatId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function pendingQuoteKeys() {
  return queuedActions().flatMap(({ op }) =>
    op.kind === "registered" && op.entity.startsWith("quote:") ? [op.entity] : []);
}

export function publishQuotes(client: QueryClient, rows: readonly QuoteDto[]) {
  client.setQueryData(["quotes"], rows);
  const chats = new Map<string, QuoteDto[]>();
  for (const [query] of client.getQueriesData({ queryKey: ["quotes", "chat"] })) {
    if (typeof query[2] === "string") chats.set(query[2], []);
  }
  for (const row of rows) {
    if (!row.chatId) continue;
    const group = chats.get(row.chatId) ?? [];
    group.push(row);
    chats.set(row.chatId, group);
  }
  for (const [id, group] of chats) {
    client.setQueryData(["quotes", "chat", id], group);
  }
}

export async function listQuotes(
  chatId?: string | null,
  signal?: AbortSignal,
): Promise<readonly QuoteDto[]> {
  const store = currentStore();
  if (!onlineManager.isOnline() && store) return localQuotes(chatId);
  const pending = new Set(pendingQuoteKeys());
  const path = chatId ? `/api/quotes?chatId=${encodeURIComponent(chatId)}` : "/api/quotes";
  const { quotes } = await authedJson<{ quotes: QuoteDto[] }>(path, { signal });
  if (signal?.aborted || currentStore() !== store) throw new Error("Download cancelled.");
  if (!store) return quotes;
  for (const entity of pendingQuoteKeys()) pending.add(entity);
  transaction(() => {
    const incoming = new Set(quotes.map(({ id }) => id));
    for (const row of localQuotes(chatId)) {
      if (!incoming.has(row.id) && !pending.has(key(row.id))) removeLocal(key(row.id));
    }
    for (const row of quotes) {
      if (!pending.has(key(row.id))) writeQuote(row);
    }
  });
  return localQuotes(chatId);
}

async function postQuote(input: QuoteDto) {
  const { quote } = await authedJson<{ quote: QuoteDto }>("/api/quotes", {
    method: "POST", json: input,
  });
  return quote;
}

registerAction<QuoteDto>("quote.create", async (row, _, client) => {
  const store = currentStore();
  const saved = await postQuote(row);
  if (currentStore() !== store) return;
  const current = getLocal<QuoteDto>(key(row.id));
  if (current) {
    transaction(() => {
      if (saved.id !== row.id) removeLocal(key(row.id));
      writeQuote({ ...saved, text: current.text });
    });
    publishQuotes(client, localQuotes());
  }
  if (saved.id !== row.id) return { tempId: row.id, serverId: saved.id };
});

export async function createQuote(input: {
  readonly text: string;
  readonly chatId?: string | null;
  readonly messageId?: string | null;
}): Promise<QuoteDto> {
  const row: QuoteDto = {
    id: randomUUID(),
    text: requireQuoteText(input.text),
    chatId: input.chatId ?? null,
    messageId: input.messageId ?? null,
    chatTitle: null,
    createdAt: new Date().toISOString(),
  };
  if (!hasStore()) return postQuote(row);
  transaction(() => {
    enqueueAction("quote.create", key(row.id), row);
    writeQuote(row);
  });
  return row;
}

async function patchQuote({ id, text }: Pick<QuoteDto, "id" | "text">) {
  await authedVoid(`/api/quotes/${encodeURIComponent(id)}`, { method: "PATCH", json: { text } });
}
registerAction("quote.update", patchQuote);

export async function updateQuote(row: QuoteDto, text: string): Promise<QuoteDto> {
  const edited = { ...row, text: requireQuoteText(text) };
  if (!hasStore()) await patchQuote(edited);
  else transaction(() => {
    enqueueAction("quote.update", key(row.id), { id: row.id, text: edited.text });
    writeQuote(edited);
  });
  return edited;
}

async function removeQuote({ id }: { id: string }) {
  try {
    await authedVoid(`/api/quotes/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch (error) {
    if (!(error instanceof HttpError && error.status === 404)) throw error;
  }
}
registerAction("quote.delete", removeQuote);

export async function deleteQuote(id: string): Promise<void> {
  if (!hasStore()) return removeQuote({ id });
  transaction(() => {
    enqueueAction("quote.delete", key(id), { id });
    removeLocal(key(id));
  });
}
