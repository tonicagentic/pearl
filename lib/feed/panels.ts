import { and, asc, eq, isNull } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { feedPanel, type FeedPanel } from "@/lib/db/schema";
import { chatCatalog } from "@/lib/json-render/catalog";

export type FeedPanelInput = {
  readonly title: string;
  readonly subtitle?: string | null;
  readonly specJson: Record<string, unknown>;
  readonly dataSource?: string | null;
  readonly stateJson?: Record<string, unknown>;
  readonly position?: number;
  readonly chatId?: string | null;
  readonly pinned?: boolean;
};

/**
 * Validate a json-render spec against Pearl's catalog.
 * Returns a human-readable error string, or null when valid.
 */
export function validateFeedPanelSpec(
  spec: unknown,
): string | null {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    return "specJson must be a json-render object.";
  }
  try {
    // catalog.validate exists on @json-render/core catalogs; fall back to
    // structural check when the runtime shape differs.
    const maybeValidate = (
      chatCatalog as {
        validate?: (s: unknown) => { success: boolean; error?: unknown };
      }
    ).validate;
    if (typeof maybeValidate === "function") {
      const result = maybeValidate(spec);
      if (!result.success) {
        return `Invalid json-render spec: ${String(result.error ?? "validation failed")}`;
      }
      return null;
    }
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid json-render spec.";
  }

  const root = spec as { root?: unknown; elements?: unknown };
  if (!root.root && !root.elements) {
    return "specJson needs a json-render root or elements tree.";
  }
  return null;
}

export async function listActiveFeedPanels(
  userId: string,
): Promise<readonly FeedPanel[]> {
  return db
    .select()
    .from(feedPanel)
    .where(and(eq(feedPanel.userId, userId), isNull(feedPanel.archivedAt)))
    .orderBy(asc(feedPanel.position), asc(feedPanel.createdAt));
}

export async function getFeedPanel(
  userId: string,
  id: string,
): Promise<FeedPanel | null> {
  const [row] = await db
    .select()
    .from(feedPanel)
    .where(and(eq(feedPanel.userId, userId), eq(feedPanel.id, id)))
    .limit(1);
  return row ?? null;
}

export async function createFeedPanel(
  userId: string,
  input: FeedPanelInput,
): Promise<FeedPanel> {
  const validationError = validateFeedPanelSpec(input.specJson);
  if (validationError) {
    throw new Error(validationError);
  }

  const siblings = await listActiveFeedPanels(userId);
  const position =
    input.position ??
    (siblings.length === 0
      ? 0
      : Math.max(...siblings.map((p) => p.position)) + 1);

  const [created] = await db
    .insert(feedPanel)
    .values({
      userId,
      title: input.title.trim(),
      subtitle: input.subtitle?.trim() || null,
      specJson: input.specJson,
      dataSource: input.dataSource ?? null,
      stateJson: input.stateJson ?? {},
      position,
      chatId: input.chatId ?? null,
      pinned: input.pinned ?? false,
    })
    .returning();
  return created!;
}

export async function updateFeedPanel(
  userId: string,
  id: string,
  patch: Partial<FeedPanelInput> & {
    readonly archivedAt?: Date | null;
  },
): Promise<FeedPanel | null> {
  const existing = await getFeedPanel(userId, id);
  if (!existing) return null;

  if (patch.specJson) {
    const validationError = validateFeedPanelSpec(patch.specJson);
    if (validationError) {
      throw new Error(validationError);
    }
  }

  const [updated] = await db
    .update(feedPanel)
    .set({
      title: patch.title?.trim() ?? existing.title,
      subtitle:
        patch.subtitle === undefined
          ? existing.subtitle
          : patch.subtitle?.trim() || null,
      specJson: patch.specJson ?? existing.specJson,
      dataSource:
        patch.dataSource === undefined
          ? existing.dataSource
          : patch.dataSource,
      stateJson: patch.stateJson ?? existing.stateJson,
      position: patch.position ?? existing.position,
      chatId: patch.chatId === undefined ? existing.chatId : patch.chatId,
      pinned: patch.pinned ?? existing.pinned,
      archivedAt:
        patch.archivedAt === undefined
          ? existing.archivedAt
          : patch.archivedAt,
      updatedAt: new Date(),
    })
    .where(eq(feedPanel.id, id))
    .returning();
  return updated ?? null;
}

export async function deleteFeedPanel(
  userId: string,
  id: string,
): Promise<boolean> {
  const existing = await getFeedPanel(userId, id);
  if (!existing) return false;
  await db.delete(feedPanel).where(eq(feedPanel.id, id));
  return true;
}

export async function archiveFeedPanel(
  userId: string,
  id: string,
): Promise<FeedPanel | null> {
  return updateFeedPanel(userId, id, { archivedAt: new Date() });
}
