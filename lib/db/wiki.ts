import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import {
  decryptWikiField,
  encryptWikiField,
  generateWikiDataKey,
  unwrapWikiDataKey,
  WikiCryptoError,
  wrapWikiDataKey,
} from "@/lib/crypto/wiki";
import { db } from "@/lib/db/client";
import { workspaceCreateId } from "@/lib/db/workspace-create-id";
import {
  user,
  userSkill,
  wikiPage,
  wikiPageRevision,
  wikiUserKey,
  type WikiPageKind,
  type WikiRevisionActor,
} from "@/lib/db/schema";

export const WIKI_TITLE_MAX = 200;
export const WIKI_BODY_MAX = 200_000;
/** Coalesce rapid saves from the same actor into one revision. */
export const WIKI_COALESCE_WINDOW_MS = 3 * 60 * 1000;
const UNTITLED = "Untitled";

export class WikiError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "WikiError";
    this.status = status;
  }
}

export type WikiPageDto = {
  readonly id: string;
  readonly parentId: string | null;
  readonly sortIndex: number;
  readonly version: number;
  readonly pageKind: WikiPageKind;
  readonly title: string;
  readonly markdown: string;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type WikiPageMetaDto = {
  readonly id: string;
  readonly parentId: string | null;
  readonly sortIndex: number;
  readonly version: number;
  readonly pageKind: WikiPageKind;
  readonly title: string;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type WikiRevisionDto = {
  readonly id: string;
  readonly pageId: string;
  readonly version: number;
  readonly title: string;
  readonly markdown: string;
  readonly actor: WikiRevisionActor;
  readonly createdAt: string;
};

type DataKeyCache = {
  readonly userId: string;
  readonly key: Buffer;
};

let dataKeyMemo: DataKeyCache | null = null;

function assertLimits(title: string, markdown: string) {
  if (title.length > WIKI_TITLE_MAX) {
    throw new WikiError(`Title must be at most ${WIKI_TITLE_MAX} characters.`);
  }
  if (markdown.length > WIKI_BODY_MAX) {
    throw new WikiError(`Body must be at most ${WIKI_BODY_MAX} characters.`);
  }
}

function normalizeTitle(title: string | undefined | null): string {
  const trimmed = (title ?? "").trim();
  return trimmed.length > 0 ? trimmed : UNTITLED;
}

async function requireNonAnonymousUser(userId: string): Promise<void> {
  const [row] = await db
    .select({ isAnonymous: user.isAnonymous })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (!row) {
    throw new WikiError("User not found.", 401);
  }
  if (row.isAnonymous) {
    throw new WikiError("Sign in to use the Wiki.", 401);
  }
}

/**
 * Load or create the user's wrapped data key. Memoized per process for the
 * last user id only (single-tenant request paths).
 */
export async function getOrCreateWikiDataKey(userId: string): Promise<Buffer> {
  if (dataKeyMemo?.userId === userId) {
    return dataKeyMemo.key;
  }

  const [existing] = await db
    .select()
    .from(wikiUserKey)
    .where(eq(wikiUserKey.userId, userId))
    .limit(1);

  if (existing) {
    const key = unwrapWikiDataKey(existing.dataKeyCiphertext);
    dataKeyMemo = { userId, key };
    return key;
  }

  const dataKey = generateWikiDataKey();
  const wrapped = wrapWikiDataKey(dataKey);
  try {
    await db.insert(wikiUserKey).values({
      userId,
      dataKeyCiphertext: wrapped.ciphertext,
      keyId: wrapped.keyId,
    });
  } catch {
    // Concurrent first-use: read the winner.
    const [race] = await db
      .select()
      .from(wikiUserKey)
      .where(eq(wikiUserKey.userId, userId))
      .limit(1);
    if (!race) {
      throw new WikiCryptoError("Could not create wiki data key.");
    }
    const key = unwrapWikiDataKey(race.dataKeyCiphertext);
    dataKeyMemo = { userId, key };
    return key;
  }

  dataKeyMemo = { userId, key: dataKey };
  return dataKey;
}

/** Test helper — drop the in-process data-key memo. */
export function clearWikiDataKeyMemo() {
  dataKeyMemo = null;
}

function toMeta(
  row: typeof wikiPage.$inferSelect,
  title: string,
): WikiPageMetaDto {
  return {
    id: row.id,
    parentId: row.parentId,
    sortIndex: row.sortIndex,
    version: row.version,
    pageKind: row.pageKind,
    title,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPage(
  row: typeof wikiPage.$inferSelect,
  title: string,
  markdown: string,
): WikiPageDto {
  return {
    ...toMeta(row, title),
    markdown,
  };
}

async function decryptPage(
  row: typeof wikiPage.$inferSelect,
  dataKey: Buffer,
): Promise<WikiPageDto> {
  return toPage(
    row,
    decryptWikiField(row.titleCiphertext, dataKey),
    decryptWikiField(row.bodyCiphertext, dataKey),
  );
}

async function decryptMeta(
  row: typeof wikiPage.$inferSelect,
  dataKey: Buffer,
): Promise<WikiPageMetaDto> {
  return toMeta(row, decryptWikiField(row.titleCiphertext, dataKey));
}

/** List pages for the tree. Live tree by default; pass trash for soft-deleted. */
export async function listWikiPages(
  userId: string,
  options: { readonly trash?: boolean } = {},
): Promise<readonly WikiPageMetaDto[]> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);
  const rows = await db
    .select()
    .from(wikiPage)
    .where(
      and(
        eq(wikiPage.userId, userId),
        options.trash ? isNotNull(wikiPage.deletedAt) : isNull(wikiPage.deletedAt),
      ),
    )
    .orderBy(asc(wikiPage.sortIndex), asc(wikiPage.createdAt));

  return Promise.all(rows.map((row) => decryptMeta(row, dataKey)));
}

export async function getWikiPage(
  userId: string,
  pageId: string,
  options?: { readonly includeDeleted?: boolean },
): Promise<WikiPageDto | null> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);
  const [row] = await db
    .select()
    .from(wikiPage)
    .where(and(eq(wikiPage.id, pageId), eq(wikiPage.userId, userId)))
    .limit(1);
  if (!row || (row.deletedAt && !options?.includeDeleted)) return null;
  return decryptPage(row, dataKey);
}

/**
 * Ensure the user has at least one live root page. Returns the tree and the
 * page to open (first root by sort, or the newly created Untitled).
 */
export async function ensureWikiBootstrap(userId: string): Promise<{
  readonly pages: readonly WikiPageMetaDto[];
  readonly openPageId: string;
}> {
  await requireNonAnonymousUser(userId);
  await migrateCustomSkillsToWiki(userId);
  let pages = await listWikiPages(userId);
  if (pages.length === 0) {
    const created = await createWikiPage(userId, {
      title: UNTITLED,
      markdown: "",
      parentId: null,
      actor: "user",
    });
    pages = await listWikiPages(userId);
    return { pages, openPageId: created.id };
  }
  const roots = pages.filter((p) => p.parentId === null);
  const open = roots[0] ?? pages[0]!;
  return { pages, openPageId: open.id };
}

/**
 * Copy legacy custom skill instructions into encrypted Wiki pages. The
 * original rows remain for export and rollback, but are disabled after the
 * encrypted Wiki copy is available so stale hidden instructions cannot keep
 * influencing the agent.
 */
async function migrateCustomSkillsToWiki(userId: string): Promise<void> {
  const skills = await db
    .select({
      id: userSkill.id,
      title: userSkill.title,
      markdown: userSkill.markdown,
      enabled: userSkill.enabled,
    })
    .from(userSkill)
    .where(and(eq(userSkill.userId, userId), eq(userSkill.source, "custom")));
  if (skills.length === 0) return;

  const migrated = await db
    .select({ legacySkillId: wikiPage.legacySkillId })
    .from(wikiPage)
    .where(eq(wikiPage.userId, userId));
  const migratedIds = new Set(
    migrated.flatMap((row) =>
      row.legacySkillId ? [row.legacySkillId] : [],
    ),
  );

  for (const skill of skills) {
    if (!migratedIds.has(skill.id)) {
      await createWikiPage(userId, {
        title: skill.title,
        markdown: skill.markdown,
        parentId: null,
        pageKind: "instruction",
        legacySkillId: skill.id,
        actor: "user",
      });
    }
    if (skill.enabled) {
      await db
        .update(userSkill)
        .set({ enabled: false, updatedAt: new Date() })
        .where(
          and(eq(userSkill.id, skill.id), eq(userSkill.userId, userId)),
        );
    }
  }
}

export async function createWikiPage(
  userId: string,
  input: {
    readonly mutationId?: string;
    readonly title?: string;
    readonly markdown?: string;
    readonly parentId?: string | null;
    readonly pageKind?: WikiPageKind;
    readonly legacySkillId?: string | null;
    readonly actor?: WikiRevisionActor;
  },
): Promise<WikiPageDto> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);
  const title = normalizeTitle(input.title);
  const markdown = input.markdown ?? "";
  assertLimits(title, markdown);
  const actor = input.actor ?? "user";
  const parentId = input.parentId ?? null;
  const pageKind = input.pageKind ?? "page";

  if (parentId) {
    const [parent] = await db
      .select({ id: wikiPage.id })
      .from(wikiPage)
      .where(
        and(
          eq(wikiPage.id, parentId),
          eq(wikiPage.userId, userId),
          isNull(wikiPage.deletedAt),
        ),
      )
      .limit(1);
    if (!parent) {
      throw new WikiError("Parent page not found.", 404);
    }
  }

  const siblingCount = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(wikiPage)
    .where(
      and(
        eq(wikiPage.userId, userId),
        parentId === null
          ? isNull(wikiPage.parentId)
          : eq(wikiPage.parentId, parentId),
        isNull(wikiPage.deletedAt),
      ),
    );

  const id = workspaceCreateId(userId, "wiki", input.mutationId) ?? randomUUID();
  const revisionId = randomUUID();
  const titleCiphertext = encryptWikiField(title, dataKey);
  const bodyCiphertext = encryptWikiField(markdown, dataKey);
  const sortIndex = siblingCount[0]?.count ?? 0;
  const now = new Date();

  // Two inserts: page then revision. neon-http cannot wrap them interactively;
  // page-without-revision is recoverable on next save. Creation is rare.
  const insertPage = db.insert(wikiPage).values({
    id,
    userId,
    parentId,
    sortIndex,
    version: 1,
    pageKind,
    legacySkillId: input.legacySkillId ?? null,
    titleCiphertext,
    bodyCiphertext,
    createdAt: now,
    updatedAt: now,
  });

  if (input.mutationId) await insertPage.onConflictDoNothing({ target: wikiPage.id });
  else await insertPage;

  const insertRevision = db.insert(wikiPageRevision).values({
    id: revisionId,
    pageId: id,
    userId,
    version: 1,
    titleCiphertext,
    bodyCiphertext,
    actor,
    createdAt: now,
  });
  if (input.mutationId) {
    // Repair a missing initial revision if the first request stopped between inserts.
    await insertRevision.onConflictDoNothing({ target: [wikiPageRevision.pageId, wikiPageRevision.version] });
    const saved = await getWikiPage(userId, id);
    if (!saved) throw new WikiError("Page already deleted.", 409);
    return saved;
  }
  await insertRevision;

  return {
    id,
    parentId,
    sortIndex,
    version: 1,
    pageKind,
    title,
    markdown,
    deletedAt: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export type SaveWikiPageResult =
  | { readonly ok: true; readonly page: WikiPageDto; readonly coalesced: boolean }
  | { readonly ok: false; readonly conflict: true; readonly page: WikiPageDto };

/**
 * Atomic save: one SQL statement updates the page (optimistic version) and
 * either inserts a new revision or coalesces into the open revision.
 */
export async function saveWikiPage(
  userId: string,
  pageId: string,
  input: {
    readonly title?: string;
    readonly markdown?: string;
    readonly expectedVersion: number;
    readonly actor?: WikiRevisionActor;
    /** Force a new revision (restore / agent write). */
    readonly forceNewRevision?: boolean;
  },
): Promise<SaveWikiPageResult> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);
  const actor: WikiRevisionActor = input.actor ?? "user";

  const [current] = await db
    .select()
    .from(wikiPage)
    .where(and(eq(wikiPage.id, pageId), eq(wikiPage.userId, userId)))
    .limit(1);

  if (!current || current.deletedAt) {
    throw new WikiError("Page not found.", 404);
  }

  const currentTitle = decryptWikiField(current.titleCiphertext, dataKey);
  const currentBody = decryptWikiField(current.bodyCiphertext, dataKey);
  const title =
    input.title !== undefined ? normalizeTitle(input.title) : currentTitle;
  const markdown =
    input.markdown !== undefined ? input.markdown : currentBody;
  assertLimits(title, markdown);

  if (title === currentTitle && markdown === currentBody) {
    return {
      ok: true,
      coalesced: false,
      page: toPage(current, currentTitle, currentBody),
    };
  }

  if (current.version !== input.expectedVersion) {
    return {
      ok: false,
      conflict: true,
      page: toPage(current, currentTitle, currentBody),
    };
  }

  const titleCiphertext = encryptWikiField(title, dataKey);
  const bodyCiphertext = encryptWikiField(markdown, dataKey);
  const revisionId = randomUUID();
  const forceNew =
    Boolean(input.forceNewRevision) || actor === "agent";
  const coalesceAfter = new Date(Date.now() - WIKI_COALESCE_WINDOW_MS);

  // Single atomic statement: update page + insert or coalesce revision.
  // neon-http has no interactive transactions; one statement is still atomic.
  const result = await db.execute(sql`
    WITH current_page AS (
      SELECT *
      FROM wiki_page
      WHERE id = ${pageId}
        AND user_id = ${userId}
        AND version = ${input.expectedVersion}
        AND deleted_at IS NULL
    ),
    latest_rev AS (
      SELECT r.*
      FROM wiki_page_revision r
      INNER JOIN current_page p ON r.page_id = p.id AND r.version = p.version
    ),
    should_coalesce AS (
      SELECT CASE
        WHEN ${forceNew} THEN false
        WHEN EXISTS (
          SELECT 1 FROM latest_rev
          WHERE actor = ${actor}
            AND created_at > ${coalesceAfter}
        ) THEN true
        ELSE false
      END AS yes
    ),
    updated AS (
      UPDATE wiki_page AS w
      SET
        title_ciphertext = ${titleCiphertext},
        body_ciphertext = ${bodyCiphertext},
        version = CASE
          WHEN (SELECT yes FROM should_coalesce) THEN w.version
          ELSE w.version + 1
        END,
        updated_at = now()
      FROM current_page p
      WHERE w.id = p.id
      RETURNING
        w.id,
        w.parent_id,
        w.sort_index,
        w.version,
        w.page_kind,
        w.deleted_at,
        w.created_at,
        w.updated_at,
        (SELECT yes FROM should_coalesce) AS coalesced
    ),
    rev_update AS (
      UPDATE wiki_page_revision AS r
      SET
        title_ciphertext = ${titleCiphertext},
        body_ciphertext = ${bodyCiphertext},
        created_at = now()
      FROM updated u
      WHERE u.coalesced
        AND r.page_id = u.id
        AND r.version = u.version
      RETURNING r.id
    ),
    rev_insert AS (
      INSERT INTO wiki_page_revision (
        id, page_id, user_id, version, title_ciphertext, body_ciphertext, actor, created_at
      )
      SELECT
        ${revisionId},
        u.id,
        ${userId},
        u.version,
        ${titleCiphertext},
        ${bodyCiphertext},
        ${actor},
        now()
      FROM updated u
      WHERE NOT u.coalesced
      RETURNING id
    )
    SELECT * FROM updated
  `);

  const rows = (
    Array.isArray(result)
      ? result
      : ((result as { rows?: unknown }).rows ?? [])
  ) as Array<{
    id: string;
    parent_id: string | null;
    sort_index: number;
    version: number;
    page_kind: WikiPageKind;
    deleted_at: Date | string | null;
    created_at: Date | string;
    updated_at: Date | string;
    coalesced: unknown;
  }>;
  const row = rows[0];

  if (!row) {
    const [fresh] = await db
      .select()
      .from(wikiPage)
      .where(and(eq(wikiPage.id, pageId), eq(wikiPage.userId, userId)))
      .limit(1);
    if (!fresh || fresh.deletedAt) {
      throw new WikiError("Page not found.", 404);
    }
    return {
      ok: false,
      conflict: true,
      page: await decryptPage(fresh, dataKey),
    };
  }

  const coalesced =
    row.coalesced === true ||
    row.coalesced === "t" ||
    row.coalesced === "true";

  return {
    ok: true,
    coalesced,
    page: {
      id: row.id,
      parentId: row.parent_id,
      sortIndex: Number(row.sort_index),
      version: Number(row.version),
      pageKind: row.page_kind,
      title,
      markdown,
      deletedAt: row.deleted_at
        ? new Date(row.deleted_at).toISOString()
        : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    },
  };
}

/** Soft-delete a page and every live descendant. */
export async function softDeleteWikiPage(
  userId: string,
  pageId: string,
): Promise<boolean> {
  await requireNonAnonymousUser(userId);
  const [root] = await db
    .select({ id: wikiPage.id })
    .from(wikiPage)
    .where(
      and(
        eq(wikiPage.id, pageId),
        eq(wikiPage.userId, userId),
        isNull(wikiPage.deletedAt),
      ),
    )
    .limit(1);
  if (!root) return false;

  const all = await db
    .select({ id: wikiPage.id, parentId: wikiPage.parentId })
    .from(wikiPage)
    .where(and(eq(wikiPage.userId, userId), isNull(wikiPage.deletedAt)));

  const children = new Map<string | null, string[]>();
  for (const row of all) {
    const key = row.parentId;
    const list = children.get(key) ?? [];
    list.push(row.id);
    children.set(key, list);
  }

  const toDelete: string[] = [];
  const walk = (id: string) => {
    toDelete.push(id);
    for (const child of children.get(id) ?? []) {
      walk(child);
    }
  };
  walk(pageId);

  const now = new Date();
  await db
    .update(wikiPage)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(wikiPage.userId, userId), inArray(wikiPage.id, toDelete)));

  return true;
}

/**
 * Restore a soft-deleted page. If it was deleted with its parent, only this
 * page (and descendants still marked deleted with the same deletedAt) come back
 * under the original parent when that parent is live; otherwise they become roots.
 */
export async function restoreWikiPageFromTrash(
  userId: string,
  pageId: string,
): Promise<WikiPageDto | null> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);
  const [row] = await db
    .select()
    .from(wikiPage)
    .where(and(eq(wikiPage.id, pageId), eq(wikiPage.userId, userId)))
    .limit(1);
  if (!row || !row.deletedAt) return null;

  const deletedAt = row.deletedAt;
  const allDeleted = await db
    .select({ id: wikiPage.id, parentId: wikiPage.parentId, deletedAt: wikiPage.deletedAt })
    .from(wikiPage)
    .where(and(eq(wikiPage.userId, userId), isNotNull(wikiPage.deletedAt)));

  const children = new Map<string | null, string[]>();
  for (const r of allDeleted) {
    const list = children.get(r.parentId) ?? [];
    list.push(r.id);
    children.set(r.parentId, list);
  }

  const subtree: string[] = [];
  const walk = (id: string) => {
    subtree.push(id);
    for (const child of children.get(id) ?? []) {
      const childRow = allDeleted.find((r) => r.id === child);
      // Same delete batch when timestamps match (subtree soft-delete).
      if (
        childRow?.deletedAt &&
        Math.abs(childRow.deletedAt.getTime() - deletedAt.getTime()) < 2000
      ) {
        walk(child);
      }
    }
  };
  walk(pageId);

  let parentId = row.parentId;
  if (parentId) {
    const [parent] = await db
      .select({ id: wikiPage.id, deletedAt: wikiPage.deletedAt })
      .from(wikiPage)
      .where(and(eq(wikiPage.id, parentId), eq(wikiPage.userId, userId)))
      .limit(1);
    if (!parent || parent.deletedAt) {
      parentId = null;
    }
  }

  const now = new Date();
  await db
    .update(wikiPage)
    .set({ deletedAt: null, updatedAt: now, parentId })
    .where(and(eq(wikiPage.userId, userId), inArray(wikiPage.id, subtree)));

  // Clear deleted_at on descendants without forcing their parentId.
  if (subtree.length > 1) {
    const descendants = subtree.filter((id) => id !== pageId);
    await db
      .update(wikiPage)
      .set({ deletedAt: null, updatedAt: now })
      .where(and(eq(wikiPage.userId, userId), inArray(wikiPage.id, descendants)));
  }

  const restored = await getWikiPage(userId, pageId);
  return restored;
}

export async function moveWikiPage(
  userId: string,
  pageId: string,
  input: {
    readonly parentId: string | null;
    readonly sortIndex: number;
  },
): Promise<WikiPageMetaDto | null> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);

  const [row] = await db
    .select()
    .from(wikiPage)
    .where(
      and(
        eq(wikiPage.id, pageId),
        eq(wikiPage.userId, userId),
        isNull(wikiPage.deletedAt),
      ),
    )
    .limit(1);
  if (!row) return null;

  if (input.parentId === pageId) {
    throw new WikiError("A page cannot be its own parent.");
  }

  if (input.parentId) {
    const [parent] = await db
      .select({ id: wikiPage.id })
      .from(wikiPage)
      .where(
        and(
          eq(wikiPage.id, input.parentId),
          eq(wikiPage.userId, userId),
          isNull(wikiPage.deletedAt),
        ),
      )
      .limit(1);
    if (!parent) {
      throw new WikiError("Parent page not found.", 404);
    }

    // Prevent cycles: walk ancestors of the new parent.
    let cursor: string | null = input.parentId;
    const seen = new Set<string>([pageId]);
    while (cursor) {
      if (seen.has(cursor)) {
        throw new WikiError("Cannot move a page under its descendant.");
      }
      seen.add(cursor);
      const [next] = await db
        .select({ parentId: wikiPage.parentId })
        .from(wikiPage)
        .where(and(eq(wikiPage.id, cursor), eq(wikiPage.userId, userId)))
        .limit(1);
      cursor = next?.parentId ?? null;
    }
  }

  const now = new Date();
  await db
    .update(wikiPage)
    .set({
      parentId: input.parentId,
      sortIndex: Math.max(0, Math.floor(input.sortIndex)),
      updatedAt: now,
    })
    .where(and(eq(wikiPage.id, pageId), eq(wikiPage.userId, userId)));

  const [updated] = await db
    .select()
    .from(wikiPage)
    .where(and(eq(wikiPage.id, pageId), eq(wikiPage.userId, userId)))
    .limit(1);
  if (!updated) return null;
  return decryptMeta(updated, dataKey);
}

export async function listWikiRevisions(
  userId: string,
  pageId: string,
): Promise<readonly WikiRevisionDto[]> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);

  const [page] = await db
    .select({ id: wikiPage.id })
    .from(wikiPage)
    .where(and(eq(wikiPage.id, pageId), eq(wikiPage.userId, userId)))
    .limit(1);
  if (!page) {
    throw new WikiError("Page not found.", 404);
  }

  const rows = await db
    .select()
    .from(wikiPageRevision)
    .where(
      and(
        eq(wikiPageRevision.pageId, pageId),
        eq(wikiPageRevision.userId, userId),
      ),
    )
    .orderBy(desc(wikiPageRevision.version));

  return rows.map((row) => ({
    id: row.id,
    pageId: row.pageId,
    version: row.version,
    title: decryptWikiField(row.titleCiphertext, dataKey),
    markdown: decryptWikiField(row.bodyCiphertext, dataKey),
    actor: row.actor as WikiRevisionActor,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function restoreWikiRevision(
  userId: string,
  pageId: string,
  revisionId: string,
  expectedVersion?: number,
): Promise<WikiPageDto> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);

  const [page] = await db
    .select()
    .from(wikiPage)
    .where(
      and(
        eq(wikiPage.id, pageId),
        eq(wikiPage.userId, userId),
        isNull(wikiPage.deletedAt),
      ),
    )
    .limit(1);
  if (!page) {
    throw new WikiError("Page not found.", 404);
  }

  const [rev] = await db
    .select()
    .from(wikiPageRevision)
    .where(
      and(
        eq(wikiPageRevision.id, revisionId),
        eq(wikiPageRevision.pageId, pageId),
        eq(wikiPageRevision.userId, userId),
      ),
    )
    .limit(1);
  if (!rev) {
    throw new WikiError("Revision not found.", 404);
  }

  const title = decryptWikiField(rev.titleCiphertext, dataKey);
  const markdown = decryptWikiField(rev.bodyCiphertext, dataKey);

  const result = await saveWikiPage(userId, pageId, {
    title,
    markdown,
    expectedVersion: expectedVersion ?? page.version,
    actor: "user",
    forceNewRevision: true,
  });

  if (!result.ok) {
    throw new WikiError(
      "Page changed while restoring. Reload and try again.",
      409,
    );
  }
  return result.page;
}

export type WikiSearchHit = {
  readonly id: string;
  readonly title: string;
  readonly snippet: string;
  readonly parentId: string | null;
};

/** Decrypt-and-scan search for one user. Fine for personal wiki sizes. */
export async function searchWiki(
  userId: string,
  query: string,
  limit = 20,
): Promise<readonly WikiSearchHit[]> {
  await requireNonAnonymousUser(userId);
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const dataKey = await getOrCreateWikiDataKey(userId);
  const rows = await db
    .select()
    .from(wikiPage)
    .where(and(eq(wikiPage.userId, userId), isNull(wikiPage.deletedAt)));

  const hits: WikiSearchHit[] = [];
  for (const row of rows) {
    const title = decryptWikiField(row.titleCiphertext, dataKey);
    const markdown = decryptWikiField(row.bodyCiphertext, dataKey);
    const titleMatch = title.toLowerCase().includes(needle);
    const bodyIndex = markdown.toLowerCase().indexOf(needle);
    if (!titleMatch && bodyIndex < 0) continue;

    let snippet = title;
    if (bodyIndex >= 0) {
      const start = Math.max(0, bodyIndex - 40);
      const end = Math.min(markdown.length, bodyIndex + needle.length + 80);
      snippet =
        (start > 0 ? "…" : "") +
        markdown.slice(start, end).replace(/\s+/g, " ").trim() +
        (end < markdown.length ? "…" : "");
    }
    hits.push({
      id: row.id,
      title,
      snippet,
      parentId: row.parentId,
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

export type WikiExportFile = {
  readonly path: string;
  readonly markdown: string;
};

/** Build a flat path tree for zip export (live pages only). */
export async function buildWikiExport(
  userId: string,
): Promise<readonly WikiExportFile[]> {
  await requireNonAnonymousUser(userId);
  const dataKey = await getOrCreateWikiDataKey(userId);
  const rows = await db
    .select()
    .from(wikiPage)
    .where(and(eq(wikiPage.userId, userId), isNull(wikiPage.deletedAt)))
    .orderBy(asc(wikiPage.sortIndex), asc(wikiPage.createdAt));

  const byParent = new Map<string | null, typeof rows>();
  for (const row of rows) {
    const list = byParent.get(row.parentId) ?? [];
    list.push(row);
    byParent.set(row.parentId, list);
  }

  const usedNames = new Map<string, number>();
  const slugify = (title: string, dir: string) => {
    const base =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "untitled";
    const key = `${dir}/${base}`;
    const n = usedNames.get(key) ?? 0;
    usedNames.set(key, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  };

  const files: WikiExportFile[] = [];
  const walk = (parentId: string | null, dir: string) => {
    for (const row of byParent.get(parentId) ?? []) {
      const title = decryptWikiField(row.titleCiphertext, dataKey);
      const markdown = decryptWikiField(row.bodyCiphertext, dataKey);
      const slug = slugify(title, dir);
      const path = dir ? `${dir}/${slug}.md` : `${slug}.md`;
      const body =
        markdown.startsWith("# ") || markdown.length === 0
          ? markdown.length === 0
            ? `# ${title}\n`
            : markdown
          : `# ${title}\n\n${markdown}`;
      files.push({ path, markdown: body });
      walk(row.id, dir ? `${dir}/${slug}` : slug);
    }
  };
  walk(null, "");
  return files;
}
