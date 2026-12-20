import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { searchGmailThreads } from "@/lib/agent/gmail-api";
import { connectedToolExport, gmailConnectionFailure } from "../lib/connected-tools.ts";
import { resolveGmailToken } from "../lib/gmail-tool-helpers.ts";

const tool = defineTool({
  description:
    "Scan Gmail mailbox pages for collaborative inbox management. Paginates across the mailbox and returns a resumable nextPageToken plus normalized thread summaries. Use query for scopes like in:inbox or is:unread; leave empty to scan everything.",
  inputSchema: z.object({
    accountId: z.string().nullish(),
    query: z.string().nullish(),
    includeSpamTrash: z.boolean().nullish(),
    startPageToken: z.string().nullish(),
    pageSize: z.number().int().min(1).max(50).nullish(),
    maxPages: z.number().int().min(1).max(20).nullish(),
    maxThreads: z.number().int().min(1).max(300).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveGmailToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return gmailConnectionFailure(auth.error);

    const pageSize = Math.min(Math.max(input.pageSize ?? 50, 1), 50);
    const maxPages = Math.min(Math.max(input.maxPages ?? 5, 1), 20);
    const maxThreads = Math.min(Math.max(input.maxThreads ?? 120, 1), 300);

    let pageToken = input.startPageToken ?? undefined;
    let pagesScanned = 0;
    let estimateFromFirstPage: number | null = null;
    const threads: Array<{
      id: string;
      snippet?: string;
      unreadMessages: number;
      hasInbox: boolean;
      lastMessage: {
        id: string;
        from: string | null;
        subject: string | null;
        date: string | null;
      } | null;
    }> = [];

    try {
      while (pagesScanned < maxPages && threads.length < maxThreads) {
        const result = await searchGmailThreads(auth.token, {
          query: input.query ?? undefined,
          pageSize,
          pageToken,
          includeSpamTrash: input.includeSpamTrash ?? undefined,
        });
        pagesScanned += 1;
        if (estimateFromFirstPage === null) {
          estimateFromFirstPage = result.resultSizeEstimate ?? null;
        }

        for (const thread of result.threads) {
          if (threads.length >= maxThreads) break;
          const messages = thread.messages ?? [];
          const unreadMessages = messages.filter((message) =>
            (message.labelIds ?? []).includes("UNREAD"),
          ).length;
          const hasInbox = messages.some((message) =>
            (message.labelIds ?? []).includes("INBOX"),
          );
          const last = messages[messages.length - 1] ?? null;
          threads.push({
            id: thread.id,
            snippet: thread.snippet,
            unreadMessages,
            hasInbox,
            lastMessage: last
              ? {
                  id: last.id,
                  from: last.from ?? null,
                  subject: last.subject ?? null,
                  date: last.date ?? null,
                }
              : null,
          });
        }

        if (!result.nextPageToken) {
          pageToken = undefined;
          break;
        }
        pageToken = result.nextPageToken;
      }

      return {
        status: "ok",
        accountId: input.accountId ?? null,
        email: auth.emailLabel,
        query: input.query ?? null,
        includeSpamTrash: input.includeSpamTrash ?? false,
        scan: {
          pagesScanned,
          threadsReturned: threads.length,
          resultSizeEstimate: estimateFromFirstPage,
          complete: !pageToken,
          nextPageToken: pageToken ?? null,
          truncated:
            Boolean(pageToken) ||
            pagesScanned >= maxPages ||
            threads.length >= maxThreads,
          limits: {
            maxPages,
            maxThreads,
            pageSize,
          },
        },
        threads,
      };
    } catch (cause) {
      return {
        status: "error",
        error: cause instanceof Error ? cause.message : "Mailbox scan failed.",
        partial: {
          pagesScanned,
          threadsReturned: threads.length,
          nextPageToken: pageToken ?? null,
        },
      };
    }
  },
});

export default defineDynamic(connectedToolExport("gmail", tool));
