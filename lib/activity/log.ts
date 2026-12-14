import { and, desc, eq, isNotNull } from "drizzle-orm";

import { QUIET_CHECK_LABEL } from "../automations/schedule.ts";
import { db } from "../db/client.ts";
import {
  agentFileRevision,
  chat,
  chatEvent,
  pearlAutomation,
  projectUpdate,
  sandboxOpen,
  usageEvent,
  wikiPageRevision,
} from "../db/schema.ts";

export type ActivityCategory =
  | "action"
  | "automation"
  | "file"
  | "wiki"
  | "notification"
  | "update";

export type ActivityActor = "agent" | "user" | "system";
export type ActivityStatus = "ok" | "pending" | "failed" | "denied";

export type ActivityItem = {
  readonly id: string;
  readonly category: ActivityCategory;
  readonly actor: ActivityActor;
  readonly status: ActivityStatus;
  readonly title: string;
  readonly detail: string | null;
  readonly createdAt: string;
  readonly chatId?: string | null;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
  readonly wikiPageId?: string | null;
  readonly costCents?: number | null;
};

export const ACTIVITY_CATEGORIES: readonly ActivityCategory[] = [
  "action",
  "automation",
  "file",
  "wiki",
  "notification",
  "update",
] as const;

export function isActivityCategory(
  value: string | null | undefined,
): value is ActivityCategory {
  return (
    typeof value === "string" &&
    (ACTIVITY_CATEGORIES as readonly string[]).includes(value)
  );
}

const AUDITED_TOOL_LABELS: Record<string, string> = {
  send_gmail_message: "Sent Gmail message",
  create_gmail_draft: "Created Gmail draft",
  apply_mail_batch: "Applied Gmail triage batch",
  write_wiki_page: "Updated Wiki page",
  delete_wiki_page: "Deleted Wiki page",
  create_pearl_automation: "Created automation",
  update_pearl_automation: "Updated automation",
  delete_pearl_automation: "Deleted automation",
  set_pearl_automation_enabled: "Toggled automation",
  create_project: "Created project",
  update_project: "Updated project",
  write_project_file: "Wrote project file",
  create_goal: "Created goal",
  update_goal: "Updated goal",
  create_issue: "Created task",
  resolve_issue: "Resolved task",
  add_update: "Posted progress update",
  send_notification: "Sent notification",
  save_capability: "Saved capability",
  archive_capability: "Archived capability",
  save_writer_preferences: "Updated writing voice",
  save_user_skill: "Saved Specialty",
  schedule_action_card: "Scheduled Feed Action Card",
  create_feed_panel: "Created Feed Panel",
  update_feed_panel: "Updated Feed Panel",
  delete_feed_panel: "Removed Feed Panel",
  confirm_step: "Requested confirmation",
  browser: "Used sandbox browser",
  desktop: "Used sandbox desktop",
};

type ChatAuditRow = {
  readonly id: string;
  readonly chatId: string;
  readonly chatTitle: string;
  readonly event: unknown;
  readonly createdAt: Date;
};

/**
 * Pure extractor: turns raw `chat_event` rows into user-readable audit items
 * for approvals and notable side-effect tools.
 */
export function extractChatAuditEvents(
  rows: readonly ChatAuditRow[],
): ActivityItem[] {
  const out: ActivityItem[] = [];

  for (const row of rows) {
    const ev = row.event as Record<string, unknown> | null;
    if (!ev || typeof ev !== "object") continue;

    const type = typeof ev.type === "string" ? ev.type : "";
    const createdAt = row.createdAt.toISOString();

    if (
      type === "input.requested" ||
      type === "approval.requested" ||
      type === "tool.approval_requested"
    ) {
      const prompt =
        readString(ev, "prompt") ??
        readString(ev, "summary") ??
        readString(ev, "toolName") ??
        row.chatTitle;
      out.push({
        id: `ev:${row.id}`,
        category: "action",
        actor: "agent",
        status: "pending",
        title: "Approval requested",
        detail: truncate(prompt, 140),
        createdAt,
        chatId: row.chatId,
      });
      continue;
    }

    if (
      type === "input.resolved" ||
      type === "approval.resolved" ||
      type === "tool.approval_resolved"
    ) {
      const decision =
        readString(ev, "decision") ??
        readString(ev, "choice") ??
        (ev.approved === false ? "denied" : ev.approved === true ? "approved" : null);
      const denied =
        decision === "deny" ||
        decision === "denied" ||
        decision === "reject" ||
        decision === "rejected" ||
        ev.approved === false;
      out.push({
        id: `ev:${row.id}`,
        category: "action",
        actor: "user",
        status: denied ? "denied" : "ok",
        title: denied ? "Action denied" : "Action approved",
        detail: row.chatTitle,
        createdAt,
        chatId: row.chatId,
      });
      continue;
    }

    if (
      type === "tool.call" ||
      type === "tool.started" ||
      type === "tool.completed" ||
      type === "tool.result" ||
      type === "tool.failed"
    ) {
      const rawTool =
        readString(ev, "toolName") ??
        readString(ev, "name") ??
        readString(ev, "tool");
      if (!rawTool) continue;
      // Strip namespace prefixes like `mail__send_gmail_message`.
      const shortTool = rawTool.includes("__")
        ? rawTool.slice(rawTool.lastIndexOf("__") + 2)
        : rawTool;
      const label = AUDITED_TOOL_LABELS[shortTool];
      if (!label) continue;
      // Prefer completion/failure over start if both exist; dedupe per call id below.
      const callId = readString(ev, "toolCallId") ?? readString(ev, "callId");
      const failed = type === "tool.failed" || ev.ok === false || Boolean(ev.error);
      const pending = type === "tool.call" || type === "tool.started";
      out.push({
        id: callId ? `tool:${row.chatId}:${callId}` : `ev:${row.id}`,
        category: "action",
        actor: "agent",
        status: failed ? "failed" : pending ? "pending" : "ok",
        title: label,
        detail: row.chatTitle,
        createdAt,
        chatId: row.chatId,
      });
    }
  }

  return out;
}

/** Deduplicate by id (preferring settled over pending), sort newest first, cap length. */
export function mergeActivityItems(
  items: readonly ActivityItem[],
  limit = 60,
): ActivityItem[] {
  const byId = new Map<string, ActivityItem>();
  for (const item of items) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }
    // Prefer terminal status (ok / failed / denied) over pending.
    if (existing.status === "pending" && item.status !== "pending") {
      byId.set(item.id, item);
    } else if (item.createdAt > existing.createdAt && existing.status === item.status) {
      byId.set(item.id, item);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, Math.max(1, limit));
}

export async function listUserActivity(
  userId: string,
  options?: {
    readonly category?: ActivityCategory | "all";
    readonly limit?: number;
  },
): Promise<ActivityItem[]> {
  const category = options?.category ?? "all";
  const limit = Math.min(Math.max(options?.limit ?? 60, 1), 150);
  const perSource = Math.min(limit, 40);

  const want = (c: ActivityCategory) => category === "all" || category === c;

  const [
    chatAuditRows,
    automations,
    quietChecks,
    fileRevisions,
    wikiRevisions,
    sandboxes,
    updates,
    usageRows,
  ] = await Promise.all([
    want("action") || want("notification")
      ? db
          .select({
            id: chatEvent.id,
            chatId: chatEvent.chatId,
            chatTitle: chat.title,
            event: chatEvent.event,
            createdAt: chatEvent.createdAt,
          })
          .from(chatEvent)
          .innerJoin(chat, eq(chatEvent.chatId, chat.id))
          .where(eq(chat.userId, userId))
          .orderBy(desc(chatEvent.createdAt))
          .limit(200)
      : Promise.resolve([]),
    want("automation")
      ? db
          .select({
            id: pearlAutomation.id,
            name: pearlAutomation.name,
            enabled: pearlAutomation.enabled,
            triggerKind: pearlAutomation.triggerKind,
            lastChatId: chat.id,
            hidden: chat.automationHidden,
            checkedAt: chat.quietCheckedAt,
            updatedAt: pearlAutomation.updatedAt,
          })
          .from(pearlAutomation)
          .leftJoin(chat, and(
            eq(chat.id, pearlAutomation.lastChatId),
            eq(chat.userId, pearlAutomation.userId),
          ))
          .where(eq(pearlAutomation.userId, userId))
          .orderBy(desc(pearlAutomation.updatedAt))
          .limit(perSource)
      : Promise.resolve([]),
    want("automation")
      ? db
          .select({ id: chat.id, title: chat.title, checkedAt: chat.quietCheckedAt })
          .from(chat)
          .where(and(eq(chat.userId, userId), isNotNull(chat.quietCheckedAt)))
          .orderBy(desc(chat.quietCheckedAt))
          .limit(perSource)
      : Promise.resolve([]),
    want("file")
      ? db
          .select({
            id: agentFileRevision.id,
            chatId: agentFileRevision.chatId,
            path: agentFileRevision.path,
            revision: agentFileRevision.revision,
            byteLength: agentFileRevision.byteLength,
            createdAt: agentFileRevision.createdAt,
          })
          .from(agentFileRevision)
          .innerJoin(chat, eq(agentFileRevision.chatId, chat.id))
          .where(eq(chat.userId, userId))
          .orderBy(desc(agentFileRevision.createdAt))
          .limit(perSource)
      : Promise.resolve([]),
    want("wiki")
      ? db
          .select({
            id: wikiPageRevision.id,
            pageId: wikiPageRevision.pageId,
            version: wikiPageRevision.version,
            actor: wikiPageRevision.actor,
            createdAt: wikiPageRevision.createdAt,
          })
          .from(wikiPageRevision)
          .where(eq(wikiPageRevision.userId, userId))
          .orderBy(desc(wikiPageRevision.createdAt))
          .limit(perSource)
      : Promise.resolve([]),
    want("action")
      ? db
          .select({
            sandboxId: sandboxOpen.sandboxId,
            label: sandboxOpen.label,
            vcpus: sandboxOpen.vcpus,
            openedAt: sandboxOpen.openedAt,
          })
          .from(sandboxOpen)
          .where(eq(sandboxOpen.userId, userId))
          .orderBy(desc(sandboxOpen.openedAt))
          .limit(perSource)
      : Promise.resolve([]),
    want("update")
      ? db
          .select({
            id: projectUpdate.id,
            body: projectUpdate.body,
            progressStatus: projectUpdate.progressStatus,
            projectId: projectUpdate.projectId,
            goalId: projectUpdate.goalId,
            createdAt: projectUpdate.createdAt,
          })
          .from(projectUpdate)
          .where(eq(projectUpdate.userId, userId))
          .orderBy(desc(projectUpdate.createdAt))
          .limit(perSource)
      : Promise.resolve([]),
    want("action")
      ? db
          .select({
            id: usageEvent.id,
            source: usageEvent.source,
            costCents: usageEvent.costCents,
            metadata: usageEvent.metadata,
            createdAt: usageEvent.createdAt,
          })
          .from(usageEvent)
          .where(eq(usageEvent.userId, userId))
          .orderBy(desc(usageEvent.createdAt))
          .limit(perSource)
      : Promise.resolve([]),
  ]);

  const items: ActivityItem[] = [];

  for (const evItem of extractChatAuditEvents(chatAuditRows)) {
    const mapped: ActivityItem =
      evItem.title === "Sent notification"
        ? { ...evItem, category: "notification" }
        : evItem;
    if (category === "all" || mapped.category === category) {
      items.push(mapped);
    }
  }

  for (const row of automations) {
    // Starting a run bumps updatedAt. Keep subsequent edits and pauses, but
    // don't duplicate the check with an "Automation active" row at start.
    if (row.enabled && row.checkedAt && row.updatedAt <= row.checkedAt) continue;
    items.push({
      id: `automation:${row.id}`,
      category: "automation",
      actor: "system",
      status: row.enabled ? "ok" : "denied",
      title: row.name,
      detail: row.enabled
        ? `Automation active (${row.triggerKind})`
        : `Automation paused (${row.triggerKind})`,
      createdAt: row.updatedAt.toISOString(),
      chatId: row.hidden ? null : row.lastChatId,
    });
  }

  for (const row of quietChecks) {
    if (!row.checkedAt) continue;
    items.push({
      id: `automation-check:${row.id}`,
      category: "automation",
      actor: "system",
      status: "ok",
      title: row.title,
      detail: QUIET_CHECK_LABEL,
      createdAt: row.checkedAt.toISOString(),
    });
  }

  for (const row of fileRevisions) {
    const filename = row.path.split("/").pop() || row.path;
    items.push({
      id: `file:${row.id}`,
      category: "file",
      actor: "agent",
      status: "ok",
      title: `Saved ${filename} (v${row.revision})`,
      detail: `${row.path} · ${formatBytes(row.byteLength)}`,
      createdAt: row.createdAt.toISOString(),
      chatId: row.chatId,
    });
  }

  for (const row of wikiRevisions) {
    items.push({
      id: `wiki:${row.id}`,
      category: "wiki",
      actor: row.actor === "agent" ? "agent" : "user",
      status: "ok",
      title: `Wiki revision v${row.version}`,
      detail: row.actor === "agent" ? "Edited by Pearl" : "Edited by you",
      createdAt: row.createdAt.toISOString(),
      wikiPageId: row.pageId,
    });
  }

  for (const row of sandboxes) {
    items.push({
      id: `sandbox:${row.sandboxId}`,
      category: "action",
      actor: "agent",
      status: "pending",
      title: `Active sandbox (${row.label})`,
      detail: `${row.vcpus} vCPU`,
      createdAt: row.openedAt.toISOString(),
    });
  }

  for (const row of updates) {
    items.push({
      id: `update:${row.id}`,
      category: "update",
      actor: "user",
      status: "ok",
      title: row.progressStatus
        ? `Progress update (${row.progressStatus.replace(/_/g, " ")})`
        : "Progress update",
      detail: truncate(row.body, 140),
      createdAt: row.createdAt.toISOString(),
      projectId: row.projectId,
      goalId: row.goalId,
    });
  }

  for (const row of usageRows) {
    // Only surface notable external/tool/sandbox usage rows, not every routine LLM token tick.
    if (row.source === "llm" || row.source === "ai_gateway") continue;
    const label = formatUsageSource(row.source);
    const meta = row.metadata ?? {};
    const chatId = typeof meta.chatId === "string" ? meta.chatId : null;
    items.push({
      id: `usage:${row.id}`,
      category: "action",
      actor: "agent",
      status: "ok",
      title: label,
      detail: row.costCents > 0 ? `$${(row.costCents / 100).toFixed(2)}` : null,
      createdAt: row.createdAt.toISOString(),
      chatId,
      costCents: row.costCents,
    });
  }

  return mergeActivityItems(items, limit);
}

function readString(obj: Record<string, unknown>, key: string): string | null {
  const val = obj[key];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
}

function truncate(text: string, max: number): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1)}…`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatUsageSource(source: string): string {
  const cleaned = source.replace(/[_-]+/g, " ").trim();
  if (!cleaned) return "External tool run";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}
