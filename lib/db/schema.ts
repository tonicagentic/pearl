import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { randomUUID } from "node:crypto";
import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import type {
  PearlAutomationTriggerConfig,
  PearlAutomationTriggerKind,
} from "@/lib/automations/types";
import type { SpokenTurn } from "@/lib/chat/spoken-turns";
import type { CodeManifest, ProjectCodeConfig } from "@/lib/coder/project-code-model";
import type { Character } from "@/lib/pearl-character/config";
import type { WorkMode } from "@/lib/work-mode";

export type {
  PearlAutomationTriggerConfig,
  PearlAutomationTriggerKind,
};

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  // Temporary guest from better-auth anonymous sign-in. Linked onto a real
  // account at sign-up / sign-in; then the guest row is deleted.
  isAnonymous: boolean("is_anonymous").notNull().default(false),
  // Retained for compatibility with existing billing readers. Always false.
  billingExempt: boolean("billing_exempt").notNull().default(false),
  // Computer Use sandbox knobs. Defaults match the previous hardcoded opens.
  sandboxBrowserTimeoutMinutes: integer("sandbox_browser_timeout_minutes")
    .notNull()
    .default(30),
  sandboxBrowserVcpus: integer("sandbox_browser_vcpus").notNull().default(2),
  sandboxCoderTimeoutMinutes: integer("sandbox_coder_timeout_minutes")
    .notNull()
    .default(45),
  sandboxCoderVcpus: integer("sandbox_coder_vcpus").notNull().default(4),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  check("user_no_billing_exemptions", sql`${table.billingExempt} = false`),
]);

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  // better-auth 1.7 scopes accounts by issuer; credential accounts use
  // "local:credential" and OAuth accounts use the provider's issuer URL.
  issuer: text("issuer").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  /**
   * Encrypted native Sign in with Apple refresh token (from exchanging the
   * authorization code). Used to revoke with Apple on account deletion.
   * better-auth's refreshToken stays empty for the id-token mobile flow.
   */
  appleNativeRefreshTokenCiphertext: text(
    "apple_native_refresh_token_ciphertext",
  ),
  appleNativeRefreshTokenKeyId: text("apple_native_refresh_token_key_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Each file conversation is keyed by its owner and stable storage identity,
// independent of folder placement and any active Home conversation.
export const fileChatTurn = pgTable(
  "file_chat_turn",
  {
    id: text("id").primaryKey().$defaultFn(() => randomUUID()),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["note", "artifact"] }).notNull(),
    fileId: text("file_id").notNull(),
    sessionId: text("session_id").notNull().unique(),
    message: text("message").notNull(),
    selection: text("selection"),
    reply: text("reply"),
    baseVersion: text("base_version").notNull(),
    draft: text("draft"),
    revision: integer("revision").notNull().default(0),
    previous: text("previous"),
    resultVersion: text("result_version"),
    undone: boolean("undone").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (row) => [index("file_chat_history").on(row.userId, row.kind, row.fileId, row.createdAt)],
);

export const chat = pgTable(
  "chat",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("New chat"),
    // Jobs describe delegation, not whether a writer has started.
    kind: text("kind", { enum: ["chat", "job"] }).notNull().default("chat"),
    eveOnly: boolean("eve_only").notNull().default(false),
    eveSession: jsonb("eve_session").$type<ClientSessionState | null>(),
    codeManifest: jsonb("code_manifest").$type<CodeManifest>(),
    historySessionId: text("history_session_id"),
    historyClaim: jsonb("history_claim").$type<{
      sessionId: string | null;
      expiresAt: number;
      ids: string[];
      afterIndex: number;
      received?: boolean;
    }>(),
    historyImportedIds: text("history_imported_ids").array().notNull().default(sql`'{}'::text[]`),
    // A scheduled run needs an eve chat for routing, but only becomes a
    // conversation if it has a result, needs attention, or gets a follow-up.
    automationHidden: boolean("automation_hidden").notNull().default(false),
    quietCheckedAt: timestamp("quiet_checked_at"),
    pendingUserMessage: text("pending_user_message"),
    pendingUserMessageCreatedAt: timestamp("pending_user_message_created_at"),
    // Live collaborative browser (separate from the eve file sandbox).
    // Name is the Vercel Sandbox id; the secret authenticates the viewer URL
    // and agent control HTTP. Never return the secret in chat list payloads.
    browserSandboxName: text("browser_sandbox_name"),
    browserControlSecret: text("browser_control_secret"),
    // screen-relay desktop sandbox (port 8080). viewerUrl includes #token=
    // and must never appear in model-visible tool results or chat lists.
    desktopSandboxName: text("desktop_sandbox_name"),
    desktopViewerUrl: text("desktop_viewer_url"),
    // Optional project workspace. Deleting a project unlinks chats
    // (set null) so history remains in the sidebar. Late reference: the
    // project table is declared below.
    projectId: text("project_id").references((): AnyPgColumn => project.id, {
      onDelete: "set null",
    }),
    // Optional businesses workspace hub. Kept as plain text because finance
    // entities live in a separate schema/database boundary.
    businessEntityId: text("business_entity_id"),
    // Optional goal. Deleting a goal unlinks the chat (set null). Late
    // reference: project_goal is declared below.
    goalId: text("goal_id").references((): AnyPgColumn => projectGoal.id, {
      onDelete: "set null",
    }),
    // Live sandbox / Expo simulator preview URLs for the Computer tab.
    // Shape: WorkbenchPreview[] from lib/workbench/types.
    previews: jsonb("previews")
      .$type<
        Array<{
          kind: "dev-server" | "expo-simulator";
          url: string;
          label: string;
          repoFullName: string | null;
        }>
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // Last time the owner opened this chat (unread = settle after this).
    lastReadAt: timestamp("last_read_at").notNull().defaultNow(),
    // Original transcripts stay readable independently of eve retention.
    spokenTurns: jsonb("spoken_turns")
      .$type<SpokenTurn[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // Legacy quick-path lines, including their original display metadata.
    quickTurns: jsonb("quick_turns")
      .$type<
        Array<{
          id: string;
          role: "user" | "assistant";
          text: string;
        }>
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // Connected remote eve agent this thread is talking through (null = Pearl).
    // Late reference: connected_agent is declared below.
    remoteAgentId: text("remote_agent_id").references(
      (): AnyPgColumn => connectedAgent.id,
      { onDelete: "set null" },
    ),
    // User-defined custom agent this thread belongs to (null = normal chat).
    // Unique: each custom agent has exactly one durable thread. Late
    // reference: custom_agent is declared below.
    customAgentId: text("custom_agent_id").references(
      (): AnyPgColumn => customAgent.id,
      { onDelete: "cascade" },
    ),
    // Built-in Pearl specialist (coder, researcher, …). Many chats per user
    // per key. Mutually exclusive with customAgentId (app-enforced).
    builtinSpecialistKey: text("builtin_specialist_key"),
    // Independent of the original specialist used to file this chat.
    workMode: text("work_mode").$type<WorkMode>().notNull().default("auto"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    check("chat_kind_check", sql`${table.kind} in ('chat', 'job')`),
    check("chat_work_mode_check", sql`${table.workMode} in ('auto', 'coder', 'researcher', 'list-builder', 'updates', 'designer', 'mail')`),
    index("idx_chat_user_kind_updated").on(table.userId, table.kind, table.updatedAt),
    index("idx_chat_user_updated").on(table.userId, table.updatedAt),
    index("idx_chat_user_created").on(table.userId, table.createdAt),
    index("idx_chat_quiet_checks")
      .on(table.userId, table.quietCheckedAt)
      .where(sql`${table.quietCheckedAt} is not null`),
    index("idx_chat_project").on(table.projectId),
    index("idx_chat_business_entity").on(table.businessEntityId),
    index("idx_chat_goal").on(table.goalId),
    index("idx_chat_remote_agent").on(table.remoteAgentId),
    uniqueIndex("idx_chat_custom_agent").on(table.customAgentId),
    index("idx_chat_user_builtin_specialist_updated")
      .on(table.userId, table.builtinSpecialistKey, table.updatedAt)
      .where(sql`${table.builtinSpecialistKey} is not null`),
    // Lookup chats from eve hooks by durable session id (jsonb path).
    index("idx_chat_eve_session_id").using(
      "btree",
      sql`(${table.eveSession} ->> 'sessionId')`,
    ),
  ],
);

export const chatEvent = pgTable(
  "chat_event",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    eventIndex: integer("event_index").notNull(),
    event: jsonb("event").$type<SessionStreamEvent>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_chat_event_chat").on(table.chatId),
    uniqueIndex("idx_chat_event_chat_index").on(table.chatId, table.eventIndex),
  ],
);

export type Chat = typeof chat.$inferSelect;
export type ChatEvent = typeof chatEvent.$inferSelect;

// Durable, sanitized transcript facts; neither an eve replay log nor a trace store.
export const chatArchiveFact = pgTable("chat_archive_fact", {
  sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().unique(),
  chatId: text("chat_id").notNull().references(() => chat.id, { onDelete: "cascade" }),
  sourceKey: text("source_key").notNull(),
  sessionId: text("session_id"),
  line: integer("line"),
  slot: integer("slot"),
  legacyIndex: integer("legacy_index"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  turnId: text("turn_id"),
  version: integer("version").notNull().default(1),
  fact: jsonb("fact").$type<import("@/lib/chat/archive").ArchiveFact>().notNull(),
}, table => [
  primaryKey({ columns: [table.chatId, table.sourceKey] }),
  index("chat_archive_fact_order").on(table.chatId, table.occurredAt, table.sequence),
  index("chat_archive_fact_legacy").on(table.chatId, table.legacyIndex).where(sql`${table.legacyIndex} is not null`),
  index("chat_archive_fact_turn").on(table.chatId, table.sessionId, table.turnId)
    .where(sql`${table.fact}->>'kind' = 'turn'`),
  index("chat_archive_fact_outcomes").on(table.chatId, table.sessionId,
    sql`(coalesce(${table.fact}->>'callId', ${table.fact}->>'interactionId'))`, table.sequence.desc())
    .where(sql`${table.fact}->>'kind' in ('tool-outcome', 'approval-outcome')`),
]);

export const chatArchiveSession = pgTable("chat_archive_session", {
  sessionId: text("session_id").primaryKey(),
  chatId: text("chat_id").notNull().references(() => chat.id, { onDelete: "cascade" }),
  nextLine: integer("next_line").notNull().default(0),
  targetLine: integer("target_line").notNull().default(0),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  status: text("status", { enum: ["pending", "complete", "unavailable"] }).notNull().default("pending"),
  ended: boolean("ended").notNull().default(false),
}, table => [
  check("chat_archive_session_status_check", sql`${table.status} in ('pending', 'complete', 'unavailable')`),
  index("chat_archive_session_due").on(table.dueAt).where(sql`${table.status} = 'pending'`),
  index("chat_archive_session_chat").on(table.chatId),
]);

export const chatArchiveBackfill = pgTable("chat_archive_backfill", {
  chatId: text("chat_id").primaryKey().references(() => chat.id, { onDelete: "cascade" }),
  nextIndex: integer("next_index").notNull().default(0),
  segment: text("segment").notNull().default("legacy"),
  priorRowsMissing: boolean("prior_rows_missing").notNull().default(false),
  stagingDigest: text("staging_digest"),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});

// Only visible chat text is indexed, never decrypted memory or Profile data.
// Migration 0090 owns the filtering views and maintenance triggers.
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
export const pearlRecallIndex = pgTable("pearl_recall_index", {
  chatId: text("chat_id").notNull().references(() => chat.id, { onDelete: "cascade" }),
  eventIndex: integer("event_index").notNull(),
  ordinal: bigint("ordinal", { mode: "number" }).notNull(),
  role: text("role").notNull(),
  occurredAt: timestamp("occurred_at").notNull(),
  document: tsvector("document").notNull(),
}, table => [
  primaryKey({ columns: [table.chatId, table.eventIndex, table.ordinal] }),
  index("pearl_recall_document_gin").using("gin", table.document),
]);

// A receipt is not a second message log. It only deduplicates send preparation.
export const chatPreparation = pgTable("chat_preparation", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  requestId: text("request_id").notNull(),
  chatId: text("chat_id").notNull().references(() => chat.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.userId, table.requestId] }),
  index("idx_chat_preparation_created").on(table.createdAt),
  index("idx_chat_preparation_chat").on(table.chatId),
]);

// Durable owner-scoped fence for server-bound first prepares, even after
// the chat and its short-lived receipt have been removed.
export const chatCreateKey = pgTable("chat_create_key", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  requestDigest: text("request_digest").notNull(),
}, table => [primaryKey({ columns: [table.userId, table.requestDigest] })]);

// One pending silent presence update per chat; the version protects a newer
// update from an older delivery's acknowledgement.
export const presenceOutbox = pgTable("presence_outbox", {
  chatId: text("chat_id").primaryKey().references(() => chat.id, { onDelete: "cascade" }),
  version: text("version").notNull(),
  availableAt: timestamp("available_at").notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
}, table => [index("idx_presence_outbox_available").on(table.availableAt)]);

// Durable copy of files the agent writes into its session sandbox. Keyed by
// chat + sandbox path so later turns, new sessions, and the web UI can read
// them after the ephemeral sandbox is gone.
export const agentFile = pgTable(
  "agent_file",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    // Reference to the durable Blob object holding the current content. Null
    // only for legacy rows written before blob-primary sync (their content
    // lives here) or writes that fell back when the Blob store was
    // unreachable.
    blobPathname: text("blob_pathname"),
    content: text("content"),
    byteLength: integer("byte_length").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_agent_file_chat").on(table.chatId),
    uniqueIndex("idx_agent_file_chat_path").on(table.chatId, table.path),
  ],
);

export type AgentFile = typeof agentFile.$inferSelect;

// Append-only history for agent files: every write_file/edit_file save
// records the new content as the next revision for its (chat, path). The
// agent_file row stays the "current" lookup; revisions are the audit trail
// that lets the UI show a real version number and, later, time-travel.
export const agentFileRevision = pgTable(
  "agent_file_revision",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    revision: integer("revision").notNull(),
    content: text("content").notNull(),
    byteLength: integer("byte_length").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_agent_file_revision_chat_path").on(table.chatId, table.path),
    uniqueIndex("idx_agent_file_revision_version").on(
      table.chatId,
      table.path,
      table.revision,
    ),
  ],
);

export type AgentFileRevision = typeof agentFileRevision.$inferSelect;

// Uploaded attachment archive: the original goes to Vercel Blob (private
// store); extracted PDF text is stored per page so the agent can read large
// documents through paged tool calls instead of one giant inline payload.
export const agentAttachment = pgTable(
  "agent_attachment",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    mediaType: text("media_type").notNull(),
    byteLength: integer("byte_length").notNull(),
    blobUrl: text("blob_url"),
    desktopBlobDigest: text("desktop_blob_digest"),
    desktopBlobState: text("desktop_blob_state").$type<"available" | "onlineOnly" | "missingSource">(),
    desktopBlobPath: text("desktop_blob_path"),
    pdfType: text("pdf_type"),
    pageCount: integer("page_count"),
    /** Per-page extracted markdown: [{ page, markdown }] or AES-256-GCM envelope. */
    pages: jsonb("pages").$type<
      | Array<{ page: number; markdown: string }>
      | { readonly __enc: "v1"; readonly ct: string }
    >(),
    extractionNote: text("extraction_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("idx_agent_attachment_user").on(table.userId)],
);

export type AgentAttachment = typeof agentAttachment.$inferSelect;

// Idempotency ledger for destructive tools: the execution key is stable for
// (tool, logical operation) — either an explicit idempotency key or a hash of
// the operation's identity. A replayed call finds its key here and must not
// re-fire the side effect; `pending` rows are how a crash between "side
// effect sent" and "result recorded" is detected instead of hidden.
export const agentToolExecution = pgTable("agent_tool_execution", {
  executionKey: text("execution_key").primaryKey(),
  toolName: text("tool_name").notNull(),
  status: text("status").notNull(), // pending | succeeded | failed
  detail: text("detail"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type AgentToolExecution = typeof agentToolExecution.$inferSelect;
export type User = typeof user.$inferSelect;

// Areas are the enduring structure of the user's life (areas of stewardship,
// never "completed"): Health, Relationships → Family …, Career → Tonic,
// Finances, Home. Issues attach to them. See
// docs/issues-areas-plan.md for the conceptual model.
export const area = pgTable(
  "area",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    properties: jsonb("properties").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    // Self-reference: the tree is flat rows; depth is derived at read time.
    // Deleting a parent cascades to descendants (the server action refuses
    // the delete while open issues exist anywhere in the subtree).
    parentId: text("parent_id").references((): AnyPgColumn => area.id, {
      onDelete: "cascade",
    }),
    sortIndex: integer("sort_index").notNull().default(0),
    // Set when the user adds this area to Routines. Seeded life-tree
    // rows and Inbox stay out of that workspace until then.
    trackedAt: timestamp("tracked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_area_user").on(table.userId),
    // Sibling names are unique (NULL parent = top level). This is what makes
    // the default-tree seed race-safe: concurrent seeds conflict and no-op.
    uniqueIndex("idx_area_sibling_name").on(
      table.userId,
      sql`coalesce(${table.parentId}, '__root__')`,
      table.name,
    ),
  ],
);

export type Area = typeof area.$inferSelect;

export const offlineCreate = pgTable(
  "offline_create",
  {
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    resource: text("resource", { enum: ["issue", "project", "goal", "note", "automation", "activity"] }).notNull(),
    operationKey: text("operation_key").notNull(),
    resourceId: text("resource_id").notNull(),
    parentVersions: jsonb("parent_versions").$type<readonly {
      entity: string; before: number; after: number;
    }[]>(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.resource, table.operationKey] }),
  ],
);

// An Issue is an unresolved thing within an area that requires future
// before it can be considered settled — not a task, not a project. Lifecycle
// beyond open/resolved is derived from the two dates (see lib/issues.ts):
// Captured → Dormant → Active → Resolved.
export const issue = pgTable(
  "issue",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    areaId: text("area_id")
      .notNull()
      .references(() => area.id, { onDelete: "cascade" }),
    // Optional project workspace. Deleting a project unfiles the task back
    // to the inbox (set null). Late reference: project is declared below.
    projectId: text("project_id").references((): AnyPgColumn => project.id, {
      onDelete: "set null",
    }),
    // Optional goal. Deleting a goal unfiles the task (set null). Late
    // reference: project_goal is declared below.
    goalId: text("goal_id").references((): AnyPgColumn => projectGoal.id, {
      onDelete: "set null",
    }),
    status: text("status", { enum: ["open", "resolved"] })
      .notNull()
      .default("open"),
    // Calendar dates on purpose: "due soon" must not become a time-zone bug.
    // dueDate — when this needs to be resolved; reviewDate — when it should
    // return to attention (the system's contract to resurface it).
    dueDate: date("due_date"),
    reviewDate: date("review_date"),
    // Provenance when spawned from a reusable task list. Deleting the list
    // or item clears these (set null) so the issue itself remains.
    listId: text("list_id").references((): AnyPgColumn => taskList.id, {
      onDelete: "set null",
    }),
    listItemId: text("list_item_id").references(
      (): AnyPgColumn => taskListItem.id,
      { onDelete: "set null" },
    ),
    listOccurrence: date("list_occurrence"),
    // What the user wrote when they finished a spawned routine.
    completionNote: text("completion_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => [
    index("idx_issue_user_status").on(table.userId, table.status),
    index("idx_issue_user_history").on(table.userId, table.createdAt, table.id),
    index("idx_issue_user_project").on(table.userId, table.projectId),
    index("idx_issue_user_goal").on(table.userId, table.goalId),
    index("idx_issue_list_item_open").on(table.listItemId, table.status),
    uniqueIndex("idx_issue_list_item_occurrence")
      .on(table.listItemId, table.listOccurrence)
      .where(
        sql`${table.listItemId} is not null and ${table.listOccurrence} is not null`,
      ),
    // One bundled routine occurrence (checklist copied onto a single task).
    uniqueIndex("idx_issue_list_occurrence_bundle")
      .on(table.listId, table.listOccurrence)
      .where(
        sql`${table.listId} is not null and ${table.listOccurrence} is not null and ${table.listItemId} is null`,
      ),
  ],
);

export type Issue = typeof issue.$inferSelect;

// Mini apps the builder subagent creates: one private GitHub repo, one fx
// session, one named Vercel Sandbox, and one production URL for the viewer.
export const miniApp = pgTable(
  "mini_app",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    // Null until publish_app creates the pearl-* GitHub repo. Drafts can
    // code in a Vercel Sandbox before GitHub is connected.
    githubOwner: text("github_owner"),
    githubRepo: text("github_repo"),
    fxSessionId: text("fx_session_id"),
    sandboxName: text("sandbox_name").notNull(),
    vercelProjectId: text("vercel_project_id"),
    productionUrl: text("production_url"),
    // Live sandbox draft preview (https://*.vercel.run) while building.
    previewUrl: text("preview_url"),
    previewPort: integer("preview_port").notNull().default(3000),
    status: text("status", {
      enum: ["draft", "building", "published", "failed"],
    })
      .notNull()
      .default("draft"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_mini_app_user").on(table.userId),
    uniqueIndex("idx_mini_app_user_slug").on(table.userId, table.slug),
    uniqueIndex("idx_mini_app_github").on(table.githubOwner, table.githubRepo),
  ],
);

export type MiniApp = typeof miniApp.$inferSelect;
export type MiniAppStatus = MiniApp["status"];

/** Sibling text files for a packaged user skill (rules/, references/, …). */
export type UserSkillFiles = Record<string, string>;

export type UserSkillSource = "custom" | "registry";

// Per-user skills loaded at turn start through eve's dynamic skill resolver.
// Filesystem skills under agent/skills/ stay the shared defaults; these rows
// are principal-scoped and never written into the project tree.
export const userSkill = pgTable(
  "user_skill",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    markdown: text("markdown").notNull(),
    files: jsonb("files").$type<UserSkillFiles>().notNull().default(sql`'{}'::jsonb`),
    enabled: boolean("enabled").notNull().default(true),
    source: text("source", { enum: ["custom", "registry"] })
      .notNull()
      .default("custom"),
    // skills.sh item name, e.g. vercel-labs/agent-skills/vercel-react-best-practices
    registryName: text("registry_name"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_user_skill_user").on(table.userId),
    uniqueIndex("idx_user_skill_user_slug").on(table.userId, table.slug),
    uniqueIndex("idx_user_skill_user_registry").on(
      table.userId,
      table.registryName,
    ),
  ],
);

export type UserSkill = typeof userSkill.$inferSelect;

// A scope row is also the migration marker. Never remove it on "clear":
// indices must not be reused and an old Blob must not resurrect forgotten facts.
export const memoryScope = pgTable("memory_scope", {
  scopeKey: text("scope_key").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(0),
  lastIndex: integer("last_index").notNull().default(-1),
  historyEnabled: boolean("history_enabled").notNull().default(true),
  historySince: timestamp("history_since", { withTimezone: true }),
  excludedChats: text("excluded_chats").array().notNull().default(sql`'{}'::text[]`),
  forgottenTurns: text("forgotten_turns").array().notNull().default(sql`'{}'::text[]`),
  legacyVersion: text("legacy_version"),
}, table => [index("memory_scope_user_idx").on(table.userId)]);

// Text, subject, provenance, project and validity metadata share one envelope.
export const memoryFact = pgTable("memory_fact", {
  scopeKey: text("scope_key").notNull().references(() => memoryScope.scopeKey, { onDelete: "cascade" }),
  factIndex: integer("fact_index").notNull(),
  ciphertext: text("ciphertext").notNull(),
}, table => [primaryKey({ columns: [table.scopeKey, table.factIndex] })]);

// Structured identity profile for fit/health/home context.
export const userProfile = pgTable("user_profile", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  displayName: text("display_name"),
  birthdate: date("birthdate"),
  nationality: text("nationality"),
  height: text("height"),
  eyeColor: text("eye_color"),
  hairColor: text("hair_color"),
  skinTone: text("skin_tone"),
  weight: text("weight"),
  build: text("build"),
  gender: text("gender"),
  measurements: text("measurements"),
  healthNotes: text("health_notes"),
  primaryResidence: text("primary_residence"),
  additionalHomes: text("additional_homes"),
  planPreferences: text("plan_preferences"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type UserProfile = typeof userProfile.$inferSelect;

export const userPearlCharacter = pgTable("user_pearl_character", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  config: jsonb("config").$type<Character>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Cross-device activation state shared by mobile and web. */
export const userOnboarding = pgTable("user_onboarding", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(2),
  status: text("status", {
    enum: ["pending", "completed", "skipped"],
  })
    .notNull()
    .default("pending"),
  focusIds: jsonb("focus_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  currentStep: text("current_step", {
    enum: ["name", "welcome", "character", "focus", "tour", "upgrade", "done"],
  })
    .notNull()
    .default("name"),
  tourCompleted: boolean("tour_completed").notNull().default(false),
  upgradeOutcome: text("upgrade_outcome", {
    enum: ["subscribed", "continued_free"],
  }),
  completedAt: timestamp("completed_at"),
  skippedAt: timestamp("skipped_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, table => [
  check("user_onboarding_current_step_check",
    sql`${table.currentStep} in ('name', 'welcome', 'character', 'focus', 'tour', 'upgrade', 'done')`),
]);

export type UserOnboarding = typeof userOnboarding.$inferSelect;

// Per-user Coder agent behavior settings (kept off Better Auth's user table so
// un-migrated deploys never break session reads).
export const userCoderSettings = pgTable("user_coder_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  modelMode: text("model_mode").notNull().default("auto"),
  prMode: text("pr_mode").notNull().default("draft"),
  pushApproval: text("push_approval").notNull().default("ask"),
  defaultRepo: text("default_repo"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type UserCoderSettings = typeof userCoderSettings.$inferSelect;

// Optional diagnostics export/review controls. Default-off and separate from
// Better Auth rows so missing migrations never break sign-in.
export const userDiagnosticsSettings = pgTable("user_diagnostics_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  shareDiagnostics: boolean("share_diagnostics").notNull().default(false),
  shareAiTraces: boolean("share_ai_traces").notNull().default(false),
  includeConversationContent: boolean("include_conversation_content")
    .notNull()
    .default(false),
  privateDailyReview: boolean("private_daily_review").notNull().default(false),
  excludedChatIds: text("excluded_chat_ids")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type UserDiagnosticsSettings = typeof userDiagnosticsSettings.$inferSelect;

// Internal private daily diagnostics summary for opted-in users.
export const diagnosticsDailyReview = pgTable(
  "diagnostics_daily_review",
  {
    id: text("id").primaryKey().$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    summary: jsonb("summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [uniqueIndex("idx_diagnostics_daily_review_user_day").on(table.userId, table.day)],
);

export type DiagnosticsDailyReview = typeof diagnosticsDailyReview.$inferSelect;

/** One in-flight or finished code release. Payload holds ids and URLs, never credentials. */
export const codeRelease = pgTable("code_release", {
  id: text("id").primaryKey().$defaultFn(() => randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  chatId: text("chat_id").notNull().references(() => chat.id, { onDelete: "cascade" }),
  dedupeKey: text("dedupe_key").notNull(),
  status: text("status").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("idx_code_release_user_key").on(table.userId, table.dedupeKey),
  index("idx_code_release_chat").on(table.chatId),
]);

export type CodeRelease = typeof codeRelease.$inferSelect;

export type ProjectStatus =
  | "backlog"
  | "planned"
  | "in_progress"
  | "ongoing"
  | "completed"
  | "canceled";

export type ProjectPriority =
  | "none"
  | "urgent"
  | "high"
  | "medium"
  | "low";

// Projects are workspaces for a body of work that outlives one chat:
// shared instructions, related chats, goals, notes, and files. Separate from
// Areas (the life tree Issues attach to).
export const project = pgTable(
  "project",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    instructions: text("instructions").notNull().default(""),
    status: text("status", {
      enum: [
        "backlog",
        "planned",
        "in_progress",
        "ongoing",
        "completed",
        "canceled",
      ],
    })
      .notNull()
      .default("backlog")
      .$type<ProjectStatus>(),
    priority: text("priority", {
      enum: ["none", "urgent", "high", "medium", "low"],
    })
      .notNull()
      .default("none")
      .$type<ProjectPriority>(),
    startDate: date("start_date"),
    targetDate: date("target_date"),
    /** Curated Lucide icon key; null falls back to a name-hash mark on clients. */
    iconKey: text("icon_key"),
    /** Project mark color token (same palette as project labels). */
    color: text("color").$type<ProjectLabelColor>(),
    /** Vercel Drive name shared by every agent sandbox in this project. Lazy. */
    driveName: text("drive_name"),
    codeConfig: jsonb("code_config").$type<ProjectCodeConfig>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_user").on(table.userId),
    uniqueIndex("idx_project_user_name").on(table.userId, table.name),
  ],
);

export type Project = typeof project.$inferSelect;

export type CapabilityKind = "skill" | "product" | "service";
export type CapabilityStatus = "active" | "exploring" | "archived";

// Marketable skills, products, and services the user can sell. Separate from
// file memory (unstructured facts), user_profile (identity/fit/home), and
// user_skill (agent playbooks). Loaded as a short index each turn; full
// fields via list_capabilities / save_capability.
export const capability = pgTable(
  "capability",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind", {
      enum: ["skill", "product", "service"],
    })
      .notNull()
      .$type<CapabilityKind>(),
    summary: text("summary").notNull(),
    audience: text("audience"),
    proof: text("proof"),
    status: text("status", {
      enum: ["active", "exploring", "archived"],
    })
      .notNull()
      .default("active")
      .$type<CapabilityStatus>(),
    projectId: text("project_id").references(() => project.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_capability_user").on(table.userId),
    index("idx_capability_user_status").on(table.userId, table.status),
    // Case-insensitive name uniqueness so a second save updates the same row.
    uniqueIndex("idx_capability_user_name").on(
      table.userId,
      sql`lower(${table.name})`,
    ),
  ],
);

export type Capability = typeof capability.$inferSelect;

export type TaskListCadence =
  | "daily"
  | "weekly"
  | "monthly"
  | "quarterly"
  | "yearly";

export type TaskListKind = "list" | "routine" | "template";

// Reusable checklists (packing, apartment maintenance). Checking an item
// only marks the list copy; a schedule (or manual spawn) materializes each
// item as a normal issue in the inbox.
export const taskList = pgTable(
  "task_list",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Where spawned tasks file. Null = Inbox (no project).
    projectId: text("project_id").references(() => project.id, {
      onDelete: "set null",
    }),
    // Null cadence = manual only (no cron spawn).
    cadence: text("cadence", {
      enum: ["daily", "weekly", "monthly", "quarterly", "yearly"],
    }),
    // 0 = Sunday … 6 = Saturday; used when cadence is weekly.
    weekday: integer("weekday"),
    // 1–28; used when cadence is monthly, quarterly, or yearly.
    monthDay: integer("month_day"),
    // 1–12. Yearly month, or the quarterly cycle's anchor month.
    month: integer("month"),
    // list = legacy per-item inbox spawn. routine = one area task.
    // template = copied onto a task when the user runs it.
    kind: text("kind", { enum: ["list", "routine", "template"] })
      .notNull()
      .default("list"),
    // Routines area. Null for legacy lists and templates.
    areaId: text("area_id").references(() => area.id, { onDelete: "set null" }),
    // Create the task this many days before the due date.
    leadDays: integer("lead_days").notNull().default(0),
    // Optional count the user is aiming for ("ship 3"). The note records the result.
    targetCount: integer("target_count"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_task_list_user").on(table.userId),
    index("idx_task_list_scheduled").on(table.userId, table.cadence),
    index("idx_task_list_area").on(table.areaId),
  ],
);

export type TaskList = typeof taskList.$inferSelect;

export const taskListItem = pgTable(
  "task_list_item",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    listId: text("list_id")
      .notNull()
      .references(() => taskList.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    notes: text("notes"),
    sortIndex: integer("sort_index").notNull().default(0),
    // Null when unchecked; set when the user ticks the checklist copy.
    checkedAt: timestamp("checked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("idx_task_list_item_list").on(table.listId, table.sortIndex)],
);

export type TaskListItem = typeof taskListItem.$inferSelect;

/** Checklist copied onto a task from a routine or template. Not live-linked. */
export const issueChecklistItem = pgTable(
  "issue_checklist_item",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    issueId: text("issue_id")
      .notNull()
      .references(() => issue.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    notes: text("notes"),
    sortIndex: integer("sort_index").notNull().default(0),
    checkedAt: timestamp("checked_at"),
    sourceItemId: text("source_item_id").references(() => taskListItem.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_issue_checklist_item_issue").on(table.issueId, table.sortIndex),
  ],
);

export type IssueChecklistItem = typeof issueChecklistItem.$inferSelect;

/** Expo push tokens registered by the mobile app for reply / HITL alerts. */
export const devicePushToken = pgTable(
  "device_push_token",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    platform: text("platform").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_device_push_token_user").on(table.userId),
    uniqueIndex("idx_device_push_token_token").on(table.token),
  ],
);

export type DevicePushToken = typeof devicePushToken.$inferSelect;

/**
 * Live client presence for push gating. Mobile uses the Expo push token as
 * clientKey; web uses a per-tab id. Heartbeats refresh updatedAt while the
 * surface is visible; background/unmount posts state=background immediately.
 */
export const clientAttention = pgTable(
  "client_attention",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    surface: text("surface").notNull(),
    clientKey: text("client_key").notNull(),
    state: text("state").notNull(),
    chatId: text("chat_id"),
    sessionId: text("session_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_client_attention_user").on(table.userId),
    uniqueIndex("idx_client_attention_user_surface_key").on(
      table.userId,
      table.surface,
      table.clientKey,
    ),
  ],
);

export type ClientAttention = typeof clientAttention.$inferSelect;

/**
 * At-most-once gate for mobile push: hooks are at-least-once, so a retried
 * step must not send a second banner for the same turn boundary.
 */
export const pushDelivery = pgTable(
  "push_delivery",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    sessionId: text("session_id").notNull(),
    turnId: text("turn_id").notNull(),
    kind: text("kind").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_push_delivery_session_turn_kind").on(
      table.sessionId,
      table.turnId,
      table.kind,
    ),
  ],
);

export type PushDelivery = typeof pushDelivery.$inferSelect;

/**
 * At-most-once gate for product email and Resend lifecycle events. The
 * recipient address and message body intentionally stay out of this ledger.
 */
export const emailDelivery = pgTable(
  "email_delivery",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id"),
    eventKey: text("event_key").notNull(),
    template: text("template").notNull(),
    status: text("status", { enum: ["claimed", "sent", "failed"] })
      .notNull()
      .default("claimed"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    sentAt: timestamp("sent_at"),
  },
  (table) => [
    uniqueIndex("idx_email_delivery_event_template").on(
      table.eventKey,
      table.template,
    ),
    index("idx_email_delivery_user_created").on(
      table.userId,
      table.createdAt,
    ),
  ],
);

export type EmailDelivery = typeof emailDelivery.$inferSelect;

/** Subscription state. Signed-in users without an active plan get the trial. */
export const billingAccount = pgTable(
  "billing_account",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Null for Apple-only subscribers until they enable web usage billing. */
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    status: text("status").notNull().default("incomplete"),
    periodStart: timestamp("period_start"),
    periodEnd: timestamp("period_end"),
    usageCapCents: integer("usage_cap_cents").notNull().default(10_000),
    metronomeCustomerId: text("metronome_customer_id"),
    /** `stripe` | `apple` — which store owns the base subscription. */
    paymentProvider: text("payment_provider").notNull().default("stripe"),
    appleOriginalTransactionId: text("apple_original_transaction_id"),
    appleProductId: text("apple_product_id"),
    appleEnvironment: text("apple_environment"),
    /** Prepaid usage credits from StoreKit or Stripe packs (does not reset monthly). */
    prepaidCreditCents: integer("prepaid_credit_cents").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_billing_account_stripe_customer").on(
      table.stripeCustomerId,
    ),
    uniqueIndex("idx_billing_account_stripe_subscription").on(
      table.stripeSubscriptionId,
    ),
    uniqueIndex("idx_billing_account_apple_original").on(
      table.appleOriginalTransactionId,
    ),
  ],
);

export type BillingAccount = typeof billingAccount.$inferSelect;

/**
 * Redeemed Apple IAP transaction ids (subscription renewals + consumables).
 * Idempotency for verify + App Store Server Notifications.
 */
export const appleIapTransaction = pgTable(
  "apple_iap_transaction",
  {
    transactionId: text("transaction_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    /** `subscription` | `consumable` */
    kind: text("kind").notNull(),
    creditCents: integer("credit_cents").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_apple_iap_transaction_user").on(table.userId),
  ],
);

export type AppleIapTransaction = typeof appleIapTransaction.$inferSelect;

/**
 * Fulfilled Stripe Checkout sessions for one-time usage packs.
 * Session id is the idempotency key so webhook retries cannot double-credit.
 */
export const stripeUsagePackPurchase = pgTable(
  "stripe_usage_pack_purchase",
  {
    sessionId: text("session_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    priceId: text("price_id").notNull(),
    lookupKey: text("lookup_key").notNull(),
    creditCents: integer("credit_cents").notNull(),
    paymentIntentId: text("payment_intent_id"),
    refundedAt: timestamp("refunded_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_stripe_usage_pack_purchase_user").on(table.userId),
    uniqueIndex("idx_stripe_usage_pack_purchase_payment_intent").on(
      table.paymentIntentId,
    ),
  ],
);

export type StripeUsagePackPurchase = typeof stripeUsagePackPurchase.$inferSelect;

export type UsageEventSource =
  | "model"
  | "exa_agent"
  | "web_search"
  | "sandbox"
  | "image";

/**
 * Append-only usage ledger. Cap enforcement and the Usage page read this
 * table. Metronome ingest uses the same idempotency key as transaction_id.
 * Non-billable usage stays local and is never ingested.
 */
export const usageEvent = pgTable(
  "usage_event",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    idempotencyKey: text("idempotency_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    periodStart: timestamp("period_start").notNull(),
    source: text("source").notNull(),
    /**
     * Exact spend in microdollars (1 USD = 1_000_000). Source of truth for
     * totals; `costCents` is a rounded mirror for Metronome / legacy caps.
     */
    costMicros: integer("cost_micros").notNull().default(0),
    costCents: integer("cost_cents").notNull(),
    billable: boolean("billable").notNull().default(true),
    ingestedAt: timestamp("ingested_at"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_usage_event_idempotency").on(table.idempotencyKey),
    index("idx_usage_event_user_period").on(
      table.userId,
      table.periodStart,
      table.createdAt,
    ),
    index("idx_usage_event_pending_ingest").on(
      table.billable,
      table.ingestedAt,
    ),
  ],
);

export type UsageEvent = typeof usageEvent.$inferSelect;

/**
 * In-flight spend reservations so two concurrent turns cannot both clear a
 * near-cap check. Released (deleted or zeroed) when the real cost lands.
 */
export const usageReservation = pgTable(
  "usage_reservation",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    periodStart: timestamp("period_start").notNull(),
    cents: integer("cents").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => [
    index("idx_usage_reservation_user_period").on(
      table.userId,
      table.periodStart,
    ),
  ],
);

export type UsageReservation = typeof usageReservation.$inferSelect;

/**
 * Active billable sandboxes. Survives process restarts / multi-instance so
 * `noteSandboxStopped` can still charge duration when the opener was another
 * isolate.
 */
export const sandboxOpen = pgTable(
  "sandbox_open",
  {
    sandboxId: text("sandbox_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    openedAt: timestamp("opened_at").notNull(),
    billableUntil: timestamp("billable_until"),
    vcpus: integer("vcpus").notNull().default(2),
    label: text("label").notNull().default("sandbox"),
  },
  (table) => [index("idx_sandbox_open_user").on(table.userId)],
);

export type SandboxOpen = typeof sandboxOpen.$inferSelect;

/** Nearby term and how this concept differs from it. */
export type ConceptSchemaDistinction = {
  readonly term: string;
  readonly difference: string;
};

export type ConceptSchemaStatus = "active" | "retired";

/**
 * Account-scoped concept definition. One current row per user + slug.
 * Bodies are loaded on demand via schema tools — never injected every turn.
 */
export const conceptSchema = pgTable(
  "concept_schema",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    statement: text("statement").notNull(),
    includes: jsonb("includes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    excludes: jsonb("excludes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    distinctions: jsonb("distinctions")
      .$type<ConceptSchemaDistinction[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    examples: jsonb("examples")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    nonExamples: jsonb("non_examples")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: text("status", { enum: ["active", "retired"] })
      .notNull()
      .default("active"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_concept_schema_user").on(table.userId),
    uniqueIndex("idx_concept_schema_user_slug").on(table.userId, table.slug),
    index("idx_concept_schema_user_status").on(table.userId, table.status),
  ],
);

export type ConceptSchema = typeof conceptSchema.$inferSelect;

/**
 * Snapshot of a concept schema after an approved create or update.
 * Retire records a revision with the last active body at that version.
 */
export const conceptSchemaRevision = pgTable(
  "concept_schema_revision",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    schemaId: text("schema_id")
      .notNull()
      .references(() => conceptSchema.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    statement: text("statement").notNull(),
    includes: jsonb("includes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    excludes: jsonb("excludes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    distinctions: jsonb("distinctions")
      .$type<ConceptSchemaDistinction[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    examples: jsonb("examples")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    nonExamples: jsonb("non_examples")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: text("status", { enum: ["active", "retired"] }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_concept_schema_revision_schema").on(table.schemaId),
    uniqueIndex("idx_concept_schema_revision_schema_version").on(
      table.schemaId,
      table.version,
    ),
  ],
);

export type ConceptSchemaRevision = typeof conceptSchemaRevision.$inferSelect;

/**
 * GitHub repos the signed-in user pinned for the phone workbench.
 * Linked onto projects via `project_pin` so a project can be a multi-repo workspace.
 */
export const workbenchPin = pgTable(
  "workbench_pin",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    vercelProjectId: text("vercel_project_id"),
    vercelTeamId: text("vercel_team_id"),
    expoProjectId: text("expo_project_id"),
    expoUpdateChannel: text("expo_update_channel"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_workbench_pin_user").on(table.userId),
    uniqueIndex("idx_workbench_pin_user_owner_name").on(
      table.userId,
      table.owner,
      table.name,
    ),
  ],
);

export type WorkbenchPinRow = typeof workbenchPin.$inferSelect;

/**
 * Links workbench pins onto a project. A pin may belong to multiple projects;
 * a project may have many pins.
 */
export const projectPin = pgTable(
  "project_pin",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    pinId: text("pin_id")
      .notNull()
      .references(() => workbenchPin.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_pin_project").on(table.projectId),
    index("idx_project_pin_pin").on(table.pinId),
    uniqueIndex("idx_project_pin_project_pin").on(table.projectId, table.pinId),
  ],
);

export type ProjectPin = typeof projectPin.$inferSelect;

/**
 * Links principal-scoped Library artifacts (Blob pathnames) onto a project.
 * Artifacts themselves live in Vercel Blob; this is the join only.
 */
export const projectArtifact = pgTable(
  "project_artifact",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pathname: text("pathname").notNull(),
    title: text("title").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_artifact_project").on(table.projectId),
    index("idx_project_artifact_user").on(table.userId),
    uniqueIndex("idx_project_artifact_project_pathname").on(
      table.projectId,
      table.pathname,
    ),
  ],
);

export type ProjectArtifact = typeof projectArtifact.$inferSelect;

/** External URL resources filed on a project (docs, dashboards, etc.). */
export const projectLink = pgTable(
  "project_link",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    url: text("url").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_link_project").on(table.projectId),
    index("idx_project_link_user").on(table.userId),
  ],
);

export type ProjectLink = typeof projectLink.$inferSelect;

export type ProjectGoalStatus = "active" | "done";

/** Progress health on a goal — separate from lifecycle active/done. */
export type GoalProgressStatus =
  | "on_track"
  | "ahead"
  | "behind"
  | "at_risk";

/** Trackable outcomes for a project workspace (distinct from Tasks/Issues). */
export const projectGoal = pgTable(
  "project_goal",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Null = standalone (inbox). Deleting a project unfiles the goal.
    projectId: text("project_id").references(() => project.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    status: text("status", { enum: ["active", "done"] })
      .notNull()
      .default("active")
      .$type<ProjectGoalStatus>(),
    progressStatus: text("progress_status", {
      enum: ["on_track", "ahead", "behind", "at_risk"],
    }).$type<GoalProgressStatus | null>(),
    targetDate: date("target_date"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_goal_project").on(table.projectId),
    index("idx_project_goal_user").on(table.userId),
    index("idx_project_goal_project_status").on(table.projectId, table.status),
  ],
);

export type ProjectGoal = typeof projectGoal.$inferSelect;

/** Freeform markdown notes — standalone or filed on a project. */
export const projectNote = pgTable(
  "project_note",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Null = standalone. Deleting a project unfiles the note.
    projectId: text("project_id").references(() => project.id, {
      onDelete: "set null",
    }),
    // Optional goal. Deleting a goal unfiles the note (set null).
    goalId: text("goal_id").references(() => projectGoal.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    markdown: text("markdown").notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_note_project").on(table.projectId),
    index("idx_project_note_goal").on(table.goalId),
    index("idx_project_note_user").on(table.userId),
  ],
);

export type ProjectNote = typeof projectNote.$inferSelect;

/**
 * Append-only progress posts on a goal and/or project. Distinct from
 * `project_note` (editable documents) and `project_goal.notes` (definition
 * of done). At least one of projectId / goalId must be set at insert time.
 */
export const projectUpdate = pgTable(
  "project_update",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => project.id, {
      onDelete: "cascade",
    }),
    goalId: text("goal_id").references(() => projectGoal.id, {
      onDelete: "cascade",
    }),
    body: text("body").notNull(),
    progressStatus: text("progress_status", {
      enum: ["on_track", "ahead", "behind", "at_risk"],
    }).$type<GoalProgressStatus | null>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_update_project_created").on(
      table.projectId,
      table.createdAt,
    ),
    index("idx_project_update_goal_created").on(table.goalId, table.createdAt),
    index("idx_project_update_user_created").on(table.userId, table.createdAt),
  ],
);

export type ProjectUpdate = typeof projectUpdate.$inferSelect;

/** Fixed palette for project labels (persisted as these tokens). */
export type ProjectLabelColor =
  | "gray"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink";

/** Per-user label catalog for projects. */
export const projectLabel = pgTable(
  "project_label",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color", {
      enum: [
        "gray",
        "red",
        "orange",
        "yellow",
        "green",
        "blue",
        "purple",
        "pink",
      ],
    })
      .notNull()
      .default("gray")
      .$type<ProjectLabelColor>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_label_user").on(table.userId),
    uniqueIndex("idx_project_label_user_name").on(
      table.userId,
      sql`lower(${table.name})`,
    ),
  ],
);

export type ProjectLabel = typeof projectLabel.$inferSelect;

/** Many-to-many: projects ↔ labels. */
export const projectLabelAssignment = pgTable(
  "project_label_assignment",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    labelId: text("label_id")
      .notNull()
      .references(() => projectLabel.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_project_label_assignment_project").on(table.projectId),
    index("idx_project_label_assignment_label").on(table.labelId),
    index("idx_project_label_assignment_user").on(table.userId),
    uniqueIndex("idx_project_label_assignment_unique").on(
      table.projectId,
      table.labelId,
    ),
  ],
);

export type ProjectLabelAssignment = typeof projectLabelAssignment.$inferSelect;

/**
 * User-saved excerpts from chat replies. Shown in the Library Quotes
 * section. chatId stays nullable so the quote survives chat deletion.
 */
export const libraryQuote = pgTable(
  "library_quote",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    chatId: text("chat_id").references(() => chat.id, {
      onDelete: "set null",
    }),
    // Eve / assistant-ui message id — messages are not a Postgres table.
    messageId: text("message_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_library_quote_user").on(table.userId),
    index("idx_library_quote_user_created").on(
      table.userId,
      table.createdAt,
    ),
  ],
);

export type LibraryQuote = typeof libraryQuote.$inferSelect;

/**
 * Google accounts linked to a Pearl user. Tokens stay in Vercel Connect.
 * `subjectId` preserves the old Gmail-only subject during migration, while
 * `workspaceSubjectId` identifies the unified Workspace grant.
 */
export const googleAccount = pgTable(
  "google_account",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Legacy Gmail Connect subject, retained until the account is unified. */
    subjectId: text("subject_id").notNull(),
    /** Unified Google Workspace Connect subject. */
    workspaceSubjectId: text("workspace_subject_id").notNull(),
    emailLabel: text("email_label"),
    nickname: text("nickname"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_google_account_user").on(table.userId),
    uniqueIndex("idx_google_account_user_subject").on(
      table.userId,
      table.subjectId,
    ),
    uniqueIndex("idx_google_account_user_workspace_subject").on(
      table.userId,
      table.workspaceSubjectId,
    ),
  ],
);

export type GoogleAccountRow = typeof googleAccount.$inferSelect;
/** @deprecated Use googleAccount. Kept while mailbox callers migrate. */
export const mailAccount = googleAccount;
/** @deprecated Use GoogleAccountRow. */
export type MailAccountRow = GoogleAccountRow;

export const MAIL_RULE_ACTIONS = [
  "archive",
  "mark_read",
  "label",
] as const;

export type MailRuleAction = (typeof MAIL_RULE_ACTIONS)[number];

/**
 * User-confirmed auto-triage rules. Matching threads are applied without
 * a fresh approval prompt; unmatched threads are only proposed.
 */
export const mailRule = pgTable(
  "mail_rule",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Null = apply across every mailbox for this user. */
    mailAccountId: text("mail_account_id").references(() => mailAccount.id, {
      onDelete: "cascade",
    }),
    matchFrom: text("match_from"),
    matchList: text("match_list"),
    matchSubject: text("match_subject"),
    action: text("action", { enum: MAIL_RULE_ACTIONS }).notNull(),
    /** Required when action is `label`. */
    labelId: text("label_id"),
    labelName: text("label_name"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_mail_rule_user").on(table.userId),
    index("idx_mail_rule_account").on(table.mailAccountId),
  ],
);

export type MailRuleRow = typeof mailRule.$inferSelect;

/**
 * iCloud Calendar accounts linked via CalDAV (Apple ID + app-specific
 * password). The password is stored only as AES-GCM ciphertext; never
 * returned to clients.
 */
export const icloudCalendarAccount = pgTable(
  "icloud_calendar_account",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Apple ID email used for CalDAV Basic auth. */
    appleId: text("apple_id").notNull(),
    nickname: text("nickname"),
    /** base64(iv || authTag || ciphertext) of the app-specific password. */
    credentialCiphertext: text("credential_ciphertext").notNull(),
    credentialKeyId: text("credential_key_id").notNull().default("v1"),
    /** Cached calendar-home-set URL after successful discovery. */
    calendarHomeUrl: text("calendar_home_url"),
    lastVerifiedAt: timestamp("last_verified_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_icloud_calendar_account_user").on(table.userId),
    uniqueIndex("idx_icloud_calendar_account_user_apple").on(
      table.userId,
      table.appleId,
    ),
  ],
);

export type IcloudCalendarAccountRow =
  typeof icloudCalendarAccount.$inferSelect;

/** Seeded catalog entry for the agent directory (not user-owned). */
export type AgentTemplateMemorySeed = {
  readonly text: string;
};

export type AgentTemplateSkillSeed = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly markdown: string;
};

export type AgentTemplateRoutineSeed = {
  readonly name: string;
  readonly cron: string;
  readonly timezone: string;
  readonly prompt: string;
};

export type AgentTemplateIntegrationSeed = {
  readonly connectionId: string;
};

export type CustomAgentRole = "manager" | "member";

/**
 * User-defined Pearl personas scoped to a project: name + standing
 * instructions, each with exactly one durable chat (chat.customAgentId).
 * Same Pearl eve agent and tools; project agents share one Vercel Drive.
 * Role is always `member` for new agents (`manager` is legacy / unused).
 */
export const customAgent = pgTable(
  "custom_agent",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["manager", "member"] })
      .notNull()
      .default("member")
      .$type<CustomAgentRole>(),
    name: text("name").notNull(),
    instructions: text("instructions").notNull().default(""),
    /** Hex accent for the identity mark (cosmos near-black default). */
    accent: text("accent").notNull().default("#0A0A0A"),
    /** Canadian-style head silhouette: oval | diamond | square | trap. */
    markShape: text("mark_shape").notNull().default("oval"),
    /** Talk kinematics: hinge | lift | chatter. */
    markTalk: text("mark_talk").notNull().default("hinge"),
    /** Eyebrows: none | line. */
    markBrows: text("mark_brows").notNull().default("none"),
    /** Idle gaze: still | wander. */
    markGaze: text("mark_gaze").notNull().default("wander"),
    /** Directory template this agent was added from, when applicable. */
    templateSlug: text("template_slug"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_custom_agent_user").on(table.userId),
    index("idx_custom_agent_project").on(table.projectId),
    uniqueIndex("idx_custom_agent_project_name").on(
      table.projectId,
      table.name,
    ),
    uniqueIndex("idx_custom_agent_project_template").on(
      table.projectId,
      table.templateSlug,
    ),
  ],
);

export type CustomAgent = typeof customAgent.$inferSelect;

/**
 * Global directory of agent templates. Seeded in migrations; the app reads
 * these rows — there is no templates folder in the repo.
 */
export const agentTemplate = pgTable(
  "agent_template",
  {
    slug: text("slug").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    category: text("category").notNull(),
    featured: boolean("featured").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    instructions: text("instructions").notNull().default(""),
    accent: text("accent").notNull().default("#0A0A0A"),
    markShape: text("mark_shape").notNull().default("oval"),
    markTalk: text("mark_talk").notNull().default("hinge"),
    markBrows: text("mark_brows").notNull().default("none"),
    markGaze: text("mark_gaze").notNull().default("wander"),
    memories: jsonb("memories")
      .$type<AgentTemplateMemorySeed[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    skills: jsonb("skills")
      .$type<AgentTemplateSkillSeed[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    routines: jsonb("routines")
      .$type<AgentTemplateRoutineSeed[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    integrations: jsonb("integrations")
      .$type<AgentTemplateIntegrationSeed[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_agent_template_category").on(table.category, table.sortOrder),
    index("idx_agent_template_featured").on(table.featured, table.sortOrder),
  ],
);

export type AgentTemplate = typeof agentTemplate.$inferSelect;

/** Facts this custom agent already knows (separate from global eve memory). */
export const customAgentMemory = pgTable(
  "custom_agent_memory",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    agentId: text("agent_id")
      .notNull()
      .references(() => customAgent.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [index("idx_custom_agent_memory_agent").on(table.agentId)],
);

export type CustomAgentMemory = typeof customAgentMemory.$inferSelect;

/** Playbooks this custom agent can load (replaces user skills while active). */
export const customAgentSkill = pgTable(
  "custom_agent_skill",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    agentId: text("agent_id")
      .notNull()
      .references(() => customAgent.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    markdown: text("markdown").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_custom_agent_skill_agent").on(table.agentId),
    uniqueIndex("idx_custom_agent_skill_agent_slug").on(
      table.agentId,
      table.slug,
    ),
  ],
);

export type CustomAgentSkill = typeof customAgentSkill.$inferSelect;

/** Jobs that run on a cron into this agent's durable chat. */
export const customAgentRoutine = pgTable(
  "custom_agent_routine",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    agentId: text("agent_id")
      .notNull()
      .references(() => customAgent.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    cron: text("cron").notNull(),
    timezone: text("timezone").notNull().default("America/Los_Angeles"),
    prompt: text("prompt").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: timestamp("last_run_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_custom_agent_routine_agent").on(table.agentId),
    index("idx_custom_agent_routine_enabled").on(table.enabled),
  ],
);

export type CustomAgentRoutine = typeof customAgentRoutine.$inferSelect;

/** Apps this custom agent may use (allowlist of connection ids). */
export const customAgentIntegration = pgTable(
  "custom_agent_integration",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    agentId: text("agent_id")
      .notNull()
      .references(() => customAgent.id, { onDelete: "cascade" }),
    connectionId: text("connection_id").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_custom_agent_integration_agent").on(table.agentId),
    uniqueIndex("idx_custom_agent_integration_agent_conn").on(
      table.agentId,
      table.connectionId,
    ),
  ],
);

export type CustomAgentIntegration = typeof customAgentIntegration.$inferSelect;

/**
 * Private eve deployments the signed-in user linked from Settings.
 * The bearer is stored only as AES-GCM ciphertext and never returned
 * to clients. Pearl calls these as remote agents via defineRemoteAgent.
 */
export const connectedAgent = pgTable(
  "connected_agent",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Display name in the composer switcher. */
    label: text("label").notNull(),
    /** Normalized https base URL of the remote eve deployment (no trailing slash). */
    url: text("url").notNull(),
    /** base64(iv || authTag || ciphertext) of the bearer token. */
    tokenCiphertext: text("token_ciphertext").notNull(),
    tokenKeyId: text("token_key_id").notNull().default("v1"),
    lastVerifiedAt: timestamp("last_verified_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_connected_agent_user").on(table.userId),
    uniqueIndex("idx_connected_agent_user_url").on(table.userId, table.url),
  ],
);

export type ConnectedAgentRow = typeof connectedAgent.$inferSelect;

/** Status for self-serve / curated directory partners Pearl can suggest. */
export type DirectoryListingStatus = "pending" | "approved" | "rejected";

/** How the listing entered the directory. */
export type DirectoryListingSource = "self_serve";

/**
 * Local businesses and creatives that Pearl may suggest.
 * Self-serve joins start as `pending`; operators approve via SQL for v1.
 */
export const directoryListing = pgTable(
  "directory_listing",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    category: text("category").notNull(),
    city: text("city").notNull(),
    region: text("region"),
    country: text("country").notNull().default("US"),
    description: text("description").notNull(),
    website: text("website"),
    instagram: text("instagram"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    status: text("status")
      .$type<DirectoryListingStatus>()
      .notNull()
      .default("pending"),
    source: text("source")
      .$type<DirectoryListingSource>()
      .notNull()
      .default("self_serve"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_directory_listing_slug").on(table.slug),
    index("idx_directory_listing_status").on(table.status, table.createdAt),
    index("idx_directory_listing_category").on(table.category, table.status),
  ],
);

export type DirectoryListing = typeof directoryListing.$inferSelect;

/**
 * UI mirror for eve dynamic schedules (pearl-automations collection).
 * Timing lives in Vercel Schedules; this row holds payload fields list/get hide.
 */
export const pearlAutomation = pgTable(
  "pearl_automation",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    instructions: text("instructions").notNull(),
    triggerKind: text("trigger_kind")
      .$type<PearlAutomationTriggerKind>()
      .notNull(),
    triggerConfig: jsonb("trigger_config")
      .$type<PearlAutomationTriggerConfig>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    timezone: text("timezone").notNull().default("America/Los_Angeles"),
    notifyPush: boolean("notify_push").notNull().default(true),
    notifyEmail: boolean("notify_email").notNull().default(true),
    enabled: boolean("enabled").notNull().default(true),
    /** Unique management name from the eve create receipt. */
    eveScheduleName: text("eve_schedule_name").notNull(),
    /** Most recent chat started by a run. */
    lastChatId: text("last_chat_id").references(() => chat.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_pearl_automation_user").on(table.userId),
    uniqueIndex("idx_pearl_automation_eve_name").on(table.eveScheduleName),
    index("idx_pearl_automation_user_enabled").on(table.userId, table.enabled),
  ],
);

export type PearlAutomation = typeof pearlAutomation.$inferSelect;

/**
 * Maps a Plaid item_id to the Pearl user who owns it. Lives in the main app
 * database (not finance RLS) so webhooks and the daily books cron can resolve
 * the user without already knowing app.user_id.
 */
export const plaidItemIndex = pgTable(
  "plaid_item_index",
  {
    itemId: text("item_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [index("idx_plaid_item_index_user").on(table.userId)],
);

export type PlaidItemIndex = typeof plaidItemIndex.$inferSelect;

/**
 * Per-user envelope key for the Wiki. The master key (`WIKI_MASTER_KEY`) wraps
 * a random 32-byte data key; page title/body ciphertext is encrypted with that
 * data key. Structure (ids, parent, order, version) stays plaintext.
 */
export const wikiUserKey = pgTable("wiki_user_key", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** base64(iv || authTag || wrapped data key) */
  dataKeyCiphertext: text("data_key_ciphertext").notNull(),
  keyId: text("key_id").notNull().default("v1"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type WikiUserKey = typeof wikiUserKey.$inferSelect;

export type WikiRevisionActor = "user" | "agent";
export type WikiPageKind = "page" | "instruction";

/**
 * One Wiki page. Nested via parentId (same tree shape as areas). Titles may
 * duplicate. Soft-delete cascades to the subtree at write time.
 */
export const wikiPage = pgTable(
  "wiki_page",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    parentId: text("parent_id").references((): AnyPgColumn => wikiPage.id, {
      onDelete: "cascade",
    }),
    sortIndex: integer("sort_index").notNull().default(0),
    version: integer("version").notNull().default(1),
    pageKind: text("page_kind", { enum: ["page", "instruction"] })
      .notNull()
      .default("page"),
    legacySkillId: text("legacy_skill_id").references(() => userSkill.id, {
      onDelete: "set null",
    }),
    titleCiphertext: text("title_ciphertext").notNull(),
    bodyCiphertext: text("body_ciphertext").notNull(),
    deletedAt: timestamp("deleted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_wiki_page_user").on(table.userId),
    index("idx_wiki_page_user_parent").on(table.userId, table.parentId),
    index("idx_wiki_page_user_deleted").on(table.userId, table.deletedAt),
    index("idx_wiki_page_user_kind").on(table.userId, table.pageKind),
    uniqueIndex("idx_wiki_page_legacy_skill").on(table.legacySkillId),
  ],
);

export type WikiPage = typeof wikiPage.$inferSelect;

/**
 * Append-only history for wiki pages. Each settled save (or coalesced update
 * of the open revision) stores encrypted title + body. Tree position is not
 * versioned; restore brings back title and body only.
 */
export const wikiPageRevision = pgTable(
  "wiki_page_revision",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    pageId: text("page_id")
      .notNull()
      .references(() => wikiPage.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    titleCiphertext: text("title_ciphertext").notNull(),
    bodyCiphertext: text("body_ciphertext").notNull(),
    actor: text("actor", { enum: ["user", "agent"] }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_wiki_page_revision_page").on(table.pageId),
    uniqueIndex("idx_wiki_page_revision_page_version").on(
      table.pageId,
      table.version,
    ),
    index("idx_wiki_page_revision_user").on(table.userId),
  ],
);

export type WikiPageRevision = typeof wikiPageRevision.$inferSelect;

/**
 * Per-user prefs for a Pearl built-in specialist (instructions overlay).
 * Integrations live in builtin_specialist_integration; integrationsConfigured
 * flips true the first time the user saves an allowlist.
 */
export const builtinSpecialistPref = pgTable(
  "builtin_specialist_pref",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    instructions: text("instructions").notNull().default(""),
    integrationsConfigured: boolean("integrations_configured")
      .notNull()
      .default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.slug] }),
    index("idx_builtin_specialist_pref_user").on(table.userId),
  ],
);

export type BuiltinSpecialistPref = typeof builtinSpecialistPref.$inferSelect;

/** Connection allowlist for a built-in specialist (only when configured). */
export const builtinSpecialistIntegration = pgTable(
  "builtin_specialist_integration",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    connectionId: text("connection_id").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_builtin_specialist_integration_user_slug").on(
      table.userId,
      table.slug,
    ),
    uniqueIndex("idx_builtin_specialist_integration_user_slug_conn").on(
      table.userId,
      table.slug,
      table.connectionId,
    ),
  ],
);

export type BuiltinSpecialistIntegration =
  typeof builtinSpecialistIntegration.$inferSelect;

export type FeedActionSource =
  | "gmail"
  | "calendar"
  | "finance"
  | "reminder"
  | "agent"
  | "automation";

export type FeedActionStatus =
  | "pending"
  | "snoozed"
  | "running"
  | "done"
  | "dismissed";

/**
 * Proactive one-tap Action Cards for the Feed (Hark-style).
 * Generated from reminders, bills, mail/calendar signals, and agent tools.
 */
export const feedActionCard = pgTable(
  "feed_action_card",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source", {
      enum: ["gmail", "calendar", "finance", "reminder", "agent", "automation"],
    })
      .notNull()
      .$type<FeedActionSource>(),
    title: text("title").notNull(),
    summary: text("summary"),
    ctaLabel: text("cta_label").notNull(),
    /** Bound prompt executed when the user taps the primary CTA. */
    prompt: text("prompt").notNull(),
    payloadJson: jsonb("payload_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text("status", {
      enum: ["pending", "snoozed", "running", "done", "dismissed"],
    })
      .notNull()
      .default("pending")
      .$type<FeedActionStatus>(),
    scheduledFor: timestamp("scheduled_for"),
    expiresAt: timestamp("expires_at"),
    chatId: text("chat_id").references(() => chat.id, { onDelete: "set null" }),
    /** Stable key so generators can upsert without duplicating cards. */
    dedupeKey: text("dedupe_key").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_feed_action_card_user_status").on(table.userId, table.status),
    index("idx_feed_action_card_user_scheduled").on(
      table.userId,
      table.scheduledFor,
    ),
    uniqueIndex("idx_feed_action_card_user_dedupe").on(
      table.userId,
      table.dedupeKey,
    ),
  ],
);

export type FeedActionCard = typeof feedActionCard.$inferSelect;

export type FeedPanelDataSource =
  | "reminders"
  | "goals"
  | "spend_summary"
  | "tasks"
  | "custom_kv"
  | null;

/**
 * Persistent Feed Panels rendered via json-render on Web and Mobile.
 * Users create them by prompting Pearl; Reply iterates the same panel.
 */
export const feedPanel = pgTable(
  "feed_panel",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    /** Validated json-render catalog spec. */
    specJson: jsonb("spec_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    dataSource: text("data_source"),
    stateJson: jsonb("state_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    position: integer("position").notNull().default(0),
    chatId: text("chat_id").references(() => chat.id, { onDelete: "set null" }),
    pinned: boolean("pinned").notNull().default(false),
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_feed_panel_user").on(table.userId),
    index("idx_feed_panel_user_position").on(table.userId, table.position),
    index("idx_feed_panel_user_archived").on(table.userId, table.archivedAt),
  ],
);

export type FeedPanel = typeof feedPanel.$inferSelect;

/**
 * Encrypted Playwright storageState for a site domain (Handoff logins).
 * Cookie/localStorage blobs never appear in model-visible tool results.
 */
export const browserSiteSession = pgTable(
  "browser_site_session",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Normalized eTLD+1, e.g. amazon.com. */
    domain: text("domain").notNull(),
    label: text("label").notNull(),
    storageStateCiphertext: text("storage_state_ciphertext").notNull(),
    lastUsedAt: timestamp("last_used_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_browser_site_session_user").on(table.userId),
    uniqueIndex("idx_browser_site_session_user_domain").on(
      table.userId,
      table.domain,
    ),
  ],
);

export type BrowserSiteSession = typeof browserSiteSession.$inferSelect;

export type AppleSyncKind = "calendar" | "reminders" | "contacts";

export type AppleDeviceActionKind =
  | "create_calendar_event"
  | "create_reminder"
  | "complete_reminder";

export type AppleDeviceActionStatus = "pending" | "applied" | "failed";

/** Per-user on-device iOS Apple sync state (Calendar, Reminders, Contacts). */
export const appleDeviceSyncState = pgTable(
  "apple_device_sync_state",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AppleSyncKind>().notNull(),
    enabled: boolean("enabled").notNull().default(false),
    lastSyncedAt: timestamp("last_synced_at"),
    selectedSourceIds: jsonb("selected_source_ids")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    itemCount: integer("item_count").notNull().default(0),
    /** Stable per-install device id from Pearl iOS sync client. */
    lastSyncDeviceId: text("last_sync_device_id"),
    /** Human-friendly iOS device label from the last successful sync. */
    lastSyncDeviceName: text("last_sync_device_name"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_apple_device_sync_state_user_kind").on(
      table.userId,
      table.kind,
    ),
  ],
);

export type AppleDeviceSyncState = typeof appleDeviceSyncState.$inferSelect;

/** Synced snapshot of EventKit calendar events from the user's iPhone. */
export const appleCalendarEvent = pgTable(
  "apple_calendar_event",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    calendarId: text("calendar_id").notNull(),
    calendarTitle: text("calendar_title"),
    title: text("title").notNull(),
    notes: text("notes"),
    location: text("location"),
    startAt: timestamp("start_at").notNull(),
    endAt: timestamp("end_at").notNull(),
    allDay: boolean("all_day").notNull().default(false),
    url: text("url"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_apple_calendar_event_user_start").on(
      table.userId,
      table.startAt,
    ),
    uniqueIndex("idx_apple_calendar_event_user_ext").on(
      table.userId,
      table.externalId,
    ),
  ],
);

export type AppleCalendarEventRow = typeof appleCalendarEvent.$inferSelect;

/** Synced snapshot of EventKit reminders from the user's iPhone. */
export const appleReminderItem = pgTable(
  "apple_reminder_item",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    listId: text("list_id").notNull(),
    listTitle: text("list_title"),
    title: text("title").notNull(),
    notes: text("notes"),
    dueAt: timestamp("due_at"),
    completed: boolean("completed").notNull().default(false),
    priority: integer("priority").notNull().default(0),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_apple_reminder_item_user_completed").on(
      table.userId,
      table.completed,
      table.dueAt,
    ),
    uniqueIndex("idx_apple_reminder_item_user_ext").on(
      table.userId,
      table.externalId,
    ),
  ],
);

export type AppleReminderItemRow = typeof appleReminderItem.$inferSelect;

/** Synced snapshot of Apple Contacts from the user's iPhone. */
export const appleContactRecord = pgTable(
  "apple_contact_record",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    fullName: text("full_name").notNull(),
    givenName: text("given_name"),
    familyName: text("family_name"),
    company: text("company"),
    emails: jsonb("emails")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    phones: jsonb("phones")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    birthday: text("birthday"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_apple_contact_record_user_name").on(
      table.userId,
      table.fullName,
    ),
    uniqueIndex("idx_apple_contact_record_user_ext").on(
      table.userId,
      table.externalId,
    ),
  ],
);

export type AppleContactRecordRow = typeof appleContactRecord.$inferSelect;

/** Approved cloud-to-phone EventKit write queue executed by the iOS app. */
export const appleDeviceAction = pgTable(
  "apple_device_action",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AppleDeviceActionKind>().notNull(),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text("status")
      .$type<AppleDeviceActionStatus>()
      .notNull()
      .default("pending"),
    error: text("error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    appliedAt: timestamp("applied_at"),
  },
  (table) => [
    index("idx_apple_device_action_user_status").on(
      table.userId,
      table.status,
      table.createdAt,
    ),
  ],
);

export type AppleDeviceActionRow = typeof appleDeviceAction.$inferSelect;

/**
 * Per-user AES-256-GCM encrypted credentials for non-OAuth / dynamic-store
 * connectors (Typefully, Luma, Apple Developer, iCloud Mail, Shopify,
 * Ticketmaster, Apple Music). Plaintext secrets never leave server runtime.
 */
export const userConnectorCredential = pgTable(
  "user_connector_credential",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    /** Safe display label (email, store domain, key ID, handle — never secret). */
    accountLabel: text("account_label"),
    /** base64(iv || authTag || ciphertext) of JSON-serialized credential fields. */
    credentialCiphertext: text("credential_ciphertext").notNull(),
    credentialKeyId: text("credential_key_id").notNull().default("v1"),
    status: text("status").notNull().default("connected"),
    lastVerifiedAt: timestamp("last_verified_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_user_connector_credential_user").on(table.userId),
    uniqueIndex("idx_user_connector_credential_user_provider").on(
      table.userId,
      table.providerId,
    ),
  ],
);

export type UserConnectorCredentialRow =
  typeof userConnectorCredential.$inferSelect;

/** Logical Files tree. Client-created IDs remain stable across offline replay. */
export const fileFolder = pgTable(
  "file_folder",
  {
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    parentId: text("parent_id"),
    name: text("name").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    foreignKey({
      name: "file_folder_parent",
      columns: [table.userId, table.parentId],
      foreignColumns: [table.userId, table.id],
    }),
    index("idx_file_folder_parent").on(table.userId, table.parentId),
    check("file_folder_name", sql`char_length(btrim(${table.name})) between 1 and 255`),
  ],
);

/** Absence means root. Neither project membership nor Blob keys change on move. */
export const filePlacement = pgTable(
  "file_placement",
  {
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    folderId: text("folder_id").notNull(),
    noteId: text("note_id").references(() => projectNote.id, { onDelete: "cascade" }),
    pathname: text("pathname"),
  },
  (table) => [
    foreignKey({
      name: "file_placement_folder",
      columns: [table.userId, table.folderId],
      foreignColumns: [fileFolder.userId, fileFolder.id],
    }),
    check("file_placement_item", sql`num_nonnulls(${table.noteId}, ${table.pathname}) = 1`),
    uniqueIndex("idx_file_placement_note").on(table.userId, table.noteId),
    uniqueIndex("idx_file_placement_artifact").on(table.userId, table.pathname),
    index("idx_file_placement_folder").on(table.userId, table.folderId),
  ],
);

