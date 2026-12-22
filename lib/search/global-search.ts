import { and, desc, eq, ilike, or } from "drizzle-orm";

import {
  decryptUserField,
  getUserDataKeyIfPresent,
} from "@/lib/crypto/user-envelope";
import { db } from "@/lib/db/client";
import {
  chat,
  issue,
  libraryQuote,
  project,
  projectGoal,
  projectNote,
} from "@/lib/db/schema";
import { searchWiki } from "@/lib/db/wiki";
import { listBusinessHubs, loadBusinessHub } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";
import { mobileQuoteHref } from "./quote-href";

export type GlobalSearchKind =
  | "chat"
  | "project"
  | "goal"
  | "task"
  | "note"
  | "business"
  | "wiki"
  | "quote";

export type GlobalSearchResult = {
  readonly kind: GlobalSearchKind;
  readonly id: string;
  readonly title: string;
  readonly snippet: string | null;
  readonly href: string;
  readonly mobileHref: string;
  readonly updatedAt: string;
  readonly status?: string | null;
};

/** Escape SQL LIKE wildcards (`%`, `_`, `\`) so user input matches literally. */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** Extract a compact single-line snippet centered around the first match. */
export function buildSearchSnippet(
  text: string | null | undefined,
  query: string,
  maxLength = 120,
): string | null {
  if (!text) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  const needle = query.trim().toLowerCase();
  if (!needle) return clean.slice(0, maxLength);

  const idx = clean.toLowerCase().indexOf(needle);
  if (idx < 0) {
    return clean.length > maxLength
      ? `${clean.slice(0, maxLength - 1).trimEnd()}…`
      : clean;
  }

  const lead = Math.max(0, idx - 36);
  const tail = Math.min(clean.length, lead + maxLength);
  const slice = clean.slice(lead, tail).trim();
  return `${lead > 0 ? "…" : ""}${slice}${tail < clean.length ? "…" : ""}`;
}

export function rankSearchResults(
  items: readonly GlobalSearchResult[],
  query: string,
  limit: number,
): GlobalSearchResult[] {
  const needle = query.trim().toLowerCase();
  const score = (item: GlobalSearchResult): number => {
    const title = item.title.toLowerCase();
    if (title === needle) return 4;
    if (title.startsWith(needle)) return 3;
    if (title.includes(needle)) return 2;
    return 1;
  };

  return [...items]
    .sort((a, b) => {
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, limit);
}

/**
 * Unified workspace search across Chats, Projects, Goals, Tasks, Notes,
 * Encrypted Wiki pages, and saved quotes for one user.
 */
export async function searchUserWorkspace(
  userId: string,
  rawQuery: string,
  options: { readonly limit?: number } = {},
): Promise<GlobalSearchResult[]> {
  const query = rawQuery.trim();
  if (query.length < 1) return [];

  const totalLimit = Math.min(Math.max(options.limit ?? 30, 1), 60);
  const perKind = Math.min(8, totalLimit);
  const pattern = `%${escapeLikePattern(query)}%`;

  const [chats, projects, goals, tasks, notes, wikiHits, businesses, businessDetails, quotes] =
    await Promise.allSettled([
      db
        .select({
          id: chat.id,
          title: chat.title,
          updatedAt: chat.updatedAt,
        })
        .from(chat)
        .where(and(
          eq(chat.userId, userId),
          eq(chat.automationHidden, false),
          ilike(chat.title, pattern),
        ))
        .orderBy(desc(chat.updatedAt))
        .limit(perKind),
      db
        .select({
          id: project.id,
          name: project.name,
          instructions: project.instructions,
          status: project.status,
          updatedAt: project.updatedAt,
        })
        .from(project)
        .where(
          and(
            eq(project.userId, userId),
            or(
              ilike(project.name, pattern),
              ilike(project.instructions, pattern),
            ),
          ),
        )
        .orderBy(desc(project.updatedAt))
        .limit(perKind),
      db
        .select({
          id: projectGoal.id,
          title: projectGoal.title,
          notes: projectGoal.notes,
          status: projectGoal.status,
          updatedAt: projectGoal.updatedAt,
        })
        .from(projectGoal)
        .where(
          and(
            eq(projectGoal.userId, userId),
            or(
              ilike(projectGoal.title, pattern),
              ilike(projectGoal.notes, pattern),
            ),
          ),
        )
        .orderBy(desc(projectGoal.updatedAt))
        .limit(perKind),
      db
        .select({
          id: issue.id,
          title: issue.title,
          description: issue.description,
          status: issue.status,
          createdAt: issue.createdAt,
        })
        .from(issue)
        .where(
          and(
            eq(issue.userId, userId),
            or(ilike(issue.title, pattern), ilike(issue.description, pattern)),
          ),
        )
        .orderBy(desc(issue.createdAt))
        .limit(perKind),
      (async () => {
        const [rows, dataKey] = await Promise.all([
          db
            .select({
              id: projectNote.id,
              title: projectNote.title,
              markdown: projectNote.markdown,
              updatedAt: projectNote.updatedAt,
            })
            .from(projectNote)
            .where(eq(projectNote.userId, userId))
            .orderBy(desc(projectNote.updatedAt))
            .limit(300),
          getUserDataKeyIfPresent(userId),
        ]);
        const needle = query.toLowerCase();
        const matches: Array<{
          id: string;
          title: string;
          markdown: string;
          updatedAt: Date;
        }> = [];
        for (const row of rows) {
          const markdown = decryptUserField(row.markdown, dataKey);
          if (
            row.title.toLowerCase().includes(needle) ||
            markdown.toLowerCase().includes(needle)
          ) {
            matches.push({ ...row, markdown });
            if (matches.length >= perKind) break;
          }
        }
        return matches;
      })(),
      searchWiki(userId, query, perKind),
      withUserDb(userId, async () => listBusinessHubs()),
      withUserDb(userId, async () => {
        const hubs = await listBusinessHubs();
        const out: Array<Awaited<ReturnType<typeof loadBusinessHub>>> = [];
        for (const hub of hubs.slice(0, perKind)) {
          out.push(await loadBusinessHub(hub.id));
        }
        return out.filter(Boolean);
      }),
      db
        .select({
          id: libraryQuote.id,
          text: libraryQuote.text,
          createdAt: libraryQuote.createdAt,
        })
        .from(libraryQuote)
        .where(
          and(
            eq(libraryQuote.userId, userId),
            ilike(libraryQuote.text, pattern),
          ),
        )
        .orderBy(desc(libraryQuote.createdAt))
        .limit(perKind),
    ]);

  const results: GlobalSearchResult[] = [];
  const nowIso = new Date().toISOString();

  if (chats.status === "fulfilled") {
    for (const row of chats.value) {
      results.push({
        kind: "chat",
        id: row.id,
        title: row.title || "Untitled chat",
        snippet: null,
        href: `/chat/${row.id}`,
        mobileHref: `/chat`,
        updatedAt: row.updatedAt.toISOString(),
      });
    }
  }

  if (projects.status === "fulfilled") {
    for (const row of projects.value) {
      results.push({
        kind: "project",
        id: row.id,
        title: row.name,
        snippet: buildSearchSnippet(row.instructions, query),
        href: `/projects/${row.id}`,
        mobileHref: `/projects/${row.id}`,
        updatedAt: row.updatedAt.toISOString(),
        status: row.status,
      });
    }
  }

  if (goals.status === "fulfilled") {
    for (const row of goals.value) {
      results.push({
        kind: "goal",
        id: row.id,
        title: row.title,
        snippet: buildSearchSnippet(row.notes, query),
        href: `/goals/${row.id}`,
        mobileHref: `/goals/${row.id}`,
        updatedAt: row.updatedAt.toISOString(),
        status: row.status,
      });
    }
  }

  if (tasks.status === "fulfilled") {
    for (const row of tasks.value) {
      results.push({
        kind: "task",
        id: row.id,
        title: row.title,
        snippet: buildSearchSnippet(row.description, query),
        href: `/tasks/${row.id}`,
        mobileHref: `/tasks/${row.id}`,
        updatedAt: row.createdAt.toISOString(),
        status: row.status,
      });
    }
  }

  if (notes.status === "fulfilled") {
    for (const row of notes.value) {
      results.push({
        kind: "note",
        id: row.id,
        title: row.title || "Untitled document",
        snippet: buildSearchSnippet(row.markdown, query),
        href: `/library/notes/${row.id}`,
        mobileHref: `/notes/${row.id}`,
        updatedAt: row.updatedAt.toISOString(),
      });
    }
  }

  if (businesses.status === "fulfilled") {
    for (const row of businesses.value) {
      if (!row.name.toLowerCase().includes(query.toLowerCase())) continue;
      results.push({
        kind: "business",
        id: row.id,
        title: row.name,
        snippet: [row.taxClass, row.formationState, row.nextObligationDue ? `Next due ${row.nextObligationDue}` : null]
          .filter(Boolean)
          .join(" · "),
        href: `/businesses/${row.id}`,
        mobileHref: `/businesses/${row.id}`,
        updatedAt: nowIso,
      });
    }
  }

  if (businessDetails.status === "fulfilled") {
    const needle = query.toLowerCase();
    for (const hub of businessDetails.value.filter(
      (value): value is NonNullable<typeof value> => Boolean(value),
    )) {
      for (const row of hub.obligations) {
        if (!row.title.toLowerCase().includes(needle)) continue;
        results.push({
          kind: "business",
          id: `${hub.primary.id}:obligation:${row.id}`,
          title: row.title,
          snippet: `Obligation · ${hub.primary.name} · due ${row.dueDate}`,
          href: `/businesses/${hub.primary.id}?tab=calendar`,
          mobileHref: `/businesses/${hub.primary.id}`,
          updatedAt: row.updatedAt ?? nowIso,
          status: row.status,
        });
      }
      for (const row of hub.documents) {
        if (!row.title.toLowerCase().includes(needle)) continue;
        results.push({
          kind: "business",
          id: `${hub.primary.id}:document:${row.id}`,
          title: row.title,
          snippet: `Document · ${hub.primary.name}`,
          href: `/businesses/${hub.primary.id}?tab=documents`,
          mobileHref: `/businesses/${hub.primary.id}`,
          updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : row.updatedAt.toISOString(),
        });
      }
    }
  }

  if (wikiHits.status === "fulfilled") {
    for (const hit of wikiHits.value) {
      results.push({
        kind: "wiki",
        id: hit.id,
        title: hit.title || "Untitled wiki page",
        snippet: hit.snippet !== hit.title ? hit.snippet : null,
        href: `/wiki/${hit.id}`,
        mobileHref: `/wiki/${hit.id}`,
        updatedAt: nowIso,
      });
    }
  }

  if (quotes.status === "fulfilled") {
    for (const row of quotes.value) {
      results.push({
        kind: "quote",
        id: row.id,
        title: buildSearchSnippet(row.text, query, 90) ?? row.text.slice(0, 90),
        snippet: null,
        href: "/library",
        mobileHref: mobileQuoteHref(row.id),
        updatedAt: row.createdAt.toISOString(),
      });
    }
  }

  return rankSearchResults(results, query, totalLimit);
}
