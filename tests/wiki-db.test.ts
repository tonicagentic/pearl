import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { ensureUserForPrincipal } from "../lib/db/issues.ts";
import { db } from "../lib/db/client.ts";
import {
  userSkill,
  wikiPage,
  wikiPageRevision,
  wikiUserKey,
} from "../lib/db/schema.ts";
import {
  WIKI_COALESCE_WINDOW_MS,
  clearWikiDataKeyMemo,
  createWikiPage,
  ensureWikiBootstrap,
  getWikiPage,
  listWikiPages,
  moveWikiPage,
  saveWikiPage,
  searchWiki,
  softDeleteWikiPage,
} from "../lib/db/wiki.ts";

const canRun =
  Boolean(process.env.DATABASE_URL?.trim()) &&
  Boolean(process.env.WIKI_MASTER_KEY?.trim());

const dbTest = canRun ? test : test.skip;

const userA = `wiki-test-a-${randomUUID()}`;
const userB = `wiki-test-b-${randomUUID()}`;

async function seedUser(id: string) {
  await ensureUserForPrincipal({
    principalId: id,
    attributes: {
      email: `${id}@wiki.test`,
      name: "Wiki Test",
    },
  });
}

dbTest("wiki: create, nest, save, coalesce, conflict, isolate", async () => {
  process.env.WIKI_MASTER_KEY ??= Buffer.alloc(32, 11).toString("base64");
  clearWikiDataKeyMemo();
  await seedUser(userA);
  await seedUser(userB);

  const [legacySkill] = await db
    .insert(userSkill)
    .values({
      userId: userA,
      slug: `weekly-review-${randomUUID()}`,
      title: "Legacy weekly review",
      description: "A reusable review workflow.",
      markdown: "Review goals and open loops.",
      source: "custom",
      enabled: true,
    })
    .returning();
  await ensureWikiBootstrap(userA);
  const migratedInstructions = await listWikiPages(userA);
  assert.ok(
    migratedInstructions.some(
      (page) =>
        page.title === "Legacy weekly review" &&
        page.pageKind === "instruction",
    ),
  );
  const [disabledLegacySkill] = await db
    .select({ enabled: userSkill.enabled })
    .from(userSkill)
    .where(eq(userSkill.id, legacySkill!.id));
  assert.equal(disabledLegacySkill?.enabled, false);

  const root = await createWikiPage(userA, {
    title: "Systems",
    markdown: "Root docs",
    actor: "user",
  });
  assert.equal(root.version, 1);
  assert.equal(root.title, "Systems");
  assert.equal(root.pageKind, "page");

  const instruction = await createWikiPage(userA, {
    title: "Weekly review",
    markdown: "Review goals and open loops.",
    pageKind: "instruction",
    actor: "user",
  });
  assert.equal(instruction.pageKind, "instruction");

  const child = await createWikiPage(userA, {
    title: "Home router",
    markdown: "Admin at 192.168.1.1",
    parentId: root.id,
    actor: "user",
  });
  assert.equal(child.parentId, root.id);

  const tree = await listWikiPages(userA);
  assert.ok(tree.some((p) => p.id === root.id));
  assert.equal(
    tree.find((p) => p.id === instruction.id)?.pageKind,
    "instruction",
  );
  assert.ok(tree.some((p) => p.id === child.id && p.parentId === root.id));

  // First content change bumps version.
  const save1 = await saveWikiPage(userA, child.id, {
    title: "Home router",
    markdown: "Admin at 192.168.1.1 — fiber uplink",
    expectedVersion: child.version,
    actor: "user",
    forceNewRevision: true,
  });
  assert.equal(save1.ok, true);
  if (!save1.ok) return;
  assert.equal(save1.page.version, child.version + 1);
  assert.equal(save1.coalesced, false);

  // Rapid follow-up from same actor coalesces (same version).
  const save2 = await saveWikiPage(userA, child.id, {
    title: "Home router",
    markdown: "Admin at 192.168.1.1 — fiber uplink, VLAN 10",
    expectedVersion: save1.page.version,
    actor: "user",
  });
  assert.equal(save2.ok, true);
  if (!save2.ok) return;
  assert.equal(save2.coalesced, true);
  assert.equal(save2.page.version, save1.page.version);

  const revisions = await db
    .select()
    .from(wikiPageRevision)
    .where(eq(wikiPageRevision.pageId, child.id));
  assert.equal(revisions.length, 2); // create v1 + one bumped save (coalesce updated)

  // Stale expectedVersion conflicts.
  const conflict = await saveWikiPage(userA, child.id, {
    title: "Home router",
    markdown: "stale",
    expectedVersion: child.version,
    actor: "user",
  });
  assert.equal(conflict.ok, false);
  if (conflict.ok) return;
  assert.equal(conflict.conflict, true);

  // Agent write always appends a new revision.
  const agentSave = await saveWikiPage(userA, child.id, {
    title: "Home router",
    markdown: "Updated by agent",
    expectedVersion: save2.page.version,
    actor: "agent",
    forceNewRevision: true,
  });
  assert.equal(agentSave.ok, true);
  if (!agentSave.ok) return;
  assert.equal(agentSave.coalesced, false);
  assert.equal(agentSave.page.version, save2.page.version + 1);

  // User B cannot see user A's pages.
  const otherTree = await listWikiPages(userB);
  assert.equal(
    otherTree.some((p) => p.id === root.id || p.id === child.id),
    false,
  );
  assert.equal(await getWikiPage(userB, child.id), null);

  const hits = await searchWiki(userA, "fiber");
  // Body may have been overwritten by agent save — search for agent text.
  const agentHits = await searchWiki(userA, "Updated by agent");
  assert.ok(agentHits.some((h) => h.id === child.id));
  void hits;
  void WIKI_COALESCE_WINDOW_MS;

  const moved = await moveWikiPage(userA, child.id, {
    parentId: null,
    sortIndex: 1,
  });
  assert.ok(moved);
  assert.equal(moved?.parentId, null);

  await softDeleteWikiPage(userA, root.id);
  assert.equal(await getWikiPage(userA, root.id), null);
});

after(async () => {
  if (!canRun) return;
  clearWikiDataKeyMemo();
  for (const userId of [userA, userB]) {
    try {
      await db.delete(wikiPageRevision).where(eq(wikiPageRevision.userId, userId));
      await db.delete(wikiPage).where(eq(wikiPage.userId, userId));
      await db.delete(wikiUserKey).where(eq(wikiUserKey.userId, userId));
      await db.delete(userSkill).where(eq(userSkill.userId, userId));
    } catch {
      // Best-effort cleanup.
    }
  }
});
