/**
 * AI SDK tools for the session-free local chat path.
 * Call app helpers with the signed-in user id — never eve defineTool / ctx.session.
 */

import { gateway } from "@ai-sdk/gateway";
import { generateImage, tool, type Tool } from "ai";
import { z } from "zod";

import { PEARL_ROUTINE_GATEWAY_OPTIONS } from "@/agent/model-router";
import { DEFAULT_IMAGE_MODEL } from "@/agent/model-selection";
import {
  enqueueAppleDeviceAction,
  getAppleSyncSourceState,
  listSyncedAppleCalendarEvents,
  listSyncedAppleReminders,
  searchSyncedAppleContacts,
} from "@/lib/apple-sync/store";
import {
  createCalendarEvent,
  getCalendarEvent,
  listCalendarEvents,
  listCalendars,
  resolveCalendarToken,
} from "@/lib/agent/calendar-api";
import {
  listDriveFiles,
  readDriveFileContent,
  resolveDriveToken,
} from "@/lib/agent/drive-api";
import { transcribeDriveAudio } from "@/lib/agent/drive-transcribe";
import {
  createGmailDraft,
  getGmailMailboxStats,
  getGmailMessage,
  getGmailThread,
  listGmailDrafts,
  listGmailLabels,
  searchGmailThreads,
} from "@/lib/agent/gmail-api";
import {
  getGithubFileContents,
  getGithubIssue,
  getGithubPullRequest,
  resolveGithubToken,
  searchGithubRepositories,
} from "@/lib/agent/github-api";
import {
  isParallelApiConfigured,
  searchParallelFlights,
  searchParallelHotels,
  searchParallelPlaces,
  searchParallelShopping,
} from "@/lib/agent/parallel-api";
import {
  getVercelDeployment,
  getVercelProject,
  listVercelDeployments,
  listVercelProjectDomains,
  listVercelProjects,
  listVercelTeams,
  resolveVercelToken,
} from "@/lib/agent/vercel-api";
import { putPrivateBlob } from "@/lib/blob/private";
import {
  buildNotConnectedToolResult,
  getQuickConnectionPrompt,
} from "@/lib/chat/connection-prompt";
import {
  QUICK_JOB_SPECIALISTS,
  type QuickJobHandoffProposal,
  type QuickStartedSession,
} from "@/lib/chat/job-handoff";
import { getLocalWeather } from "@/lib/agent/weather-api";
import {
  getProfileForPrincipal,
  type ProfileReadField,
} from "@/agent/lib/user-profile";
import { PROFILE_FIELDS } from "@/lib/profile/validation";
import { listCapabilitiesForPrincipal } from "@/agent/lib/capabilities";
import { listAutomations } from "@/lib/automations/store";
import {
  createArea,
  createIssue,
  findAreaByName,
  getArea,
  listAreas,
  listOpenIssues,
  resolveIssue,
  type AreaNode,
} from "@/lib/db/issues";
import {
  createGoal,
  getGoal,
  listAllGoals,
  listProjectGoals,
  updateGoal,
} from "@/lib/db/project-goals";
import {
  getProject,
  getProjectByName,
  listProjectIssueCounts,
  listProjects,
} from "@/lib/db/projects";
import { createChat } from "@/lib/db/queries";
import {
  createWikiPage,
  getWikiPage,
  listWikiPages,
  saveWikiPage,
  searchWiki,
} from "@/lib/db/wiki";
import {
  loadRoutinesWorkspace,
  readRoutine,
} from "@/lib/db/routines";
import {
  buildAccountsPayload,
  buildTransactionsPayload,
} from "@/lib/finance/api-v1";
import { withUserDb } from "@/lib/finance/db";
import { currentYearMonth } from "@/lib/finance/money";
import { prisma as financePrisma } from "@/lib/finance/prisma";
import { getMonthSpendSummary } from "@/lib/finance/spend-summary";
import { issueState, todayIso } from "@/lib/issues";
import {
  getGmailTokenForMailbox,
  listMailAccounts,
} from "@/lib/mail/accounts";
import { listGoogleAccountSummaries } from "@/lib/google/accounts";
import {
  listProfileMemory,
  MemoryUnavailableError,
  mutateProfileMemory,
} from "@/lib/memory/profile-document";
import { MemoryInputError } from "@/lib/memory/file-document";
import { checkEvidence } from "@/lib/memory/facts";
import { eligibleFacts } from "@/lib/memory/relevance";
import {
  listProjectFiles,
  readProjectFileByArtifactId,
  readProjectFileBySlug,
} from "@/lib/project-files";

/** Quick-path waiting strings. Full eve sessions use `lib/tool-display-catalog.ts`. */
export const LOCAL_CHAT_TOOL_LABELS: Readonly<Record<string, string>> = {
  escalate: "Opening full agent",
  propose_job_handoff: "Preparing Job proposal",
  start_eve_session: "Starting full Job session",
  list_google_accounts: "Checking your Google accounts",
  list_mail_accounts: "Checking your mailboxes",
  get_gmail_mailbox_stats: "Checking unread counts",
  search_gmail_threads: "Checking your mail",
  get_gmail_thread: "Reading a thread",
  get_gmail_message: "Reading a message",
  list_gmail_labels: "Listing mail labels",
  list_gmail_drafts: "Listing drafts",
  create_gmail_draft: "Creating a draft",
  list_calendars: "Checking your calendars",
  list_calendar_events: "Checking your calendar",
  get_calendar_event: "Reading an event",
  create_calendar_event: "Creating a calendar event",
  list_drive_files: "Searching Google Drive",
  read_drive_file: "Reading a Drive file",
  transcribe_drive_audio: "Transcribing Drive audio",
  list_apple_calendar_events: "Checking your Apple Calendar",
  create_apple_calendar_event: "Adding to Apple Calendar",
  list_apple_reminders: "Checking your Apple Reminders",
  create_apple_reminder: "Adding an Apple Reminder",
  complete_apple_reminder: "Updating an Apple Reminder",
  search_apple_contacts: "Searching your contacts",
  list_finance_accounts: "Checking your accounts",
  get_spend_summary: "Checking your spend",
  search_finance_transactions: "Searching transactions",
  search_github_repositories: "Searching GitHub",
  get_github_file_contents: "Reading a GitHub file",
  get_github_issue: "Reading a GitHub issue",
  get_github_pull_request: "Reading a pull request",
  list_vercel_teams: "Checking Vercel teams",
  list_vercel_projects: "Listing Vercel projects",
  get_vercel_project: "Reading a Vercel project",
  list_vercel_deployments: "Listing deployments",
  get_vercel_deployment: "Reading a deployment",
  list_vercel_project_domains: "Listing domains",
  web_search: "Searching the web",
  search_shopping: "Searching products",
  search_flights: "Searching flights",
  search_places: "Searching places",
  search_hotels: "Searching hotels",
  generate_image: "Generating an image",
  list_memories: "Reading your memories",
  add_memory: "Saving a memory",
  update_memory: "Updating a memory",
  remove_memory: "Removing a memory",
  list_wiki_pages: "Listing wiki pages",
  list_routines: "Reading routines",
  read_routine: "Reading a routine",
  list_responsibilities: "Reading routines",
  read_responsibility: "Reading a routine",
  search_wiki: "Searching the wiki",
  read_wiki_page: "Reading a wiki page",
  write_wiki_page: "Saving wiki page",
  list_goals: "Checking your goals",
  create_goal: "Creating a goal",
  update_goal: "Updating a goal",
  list_projects: "Listing your projects",
  list_issues: "Checking your tasks",
  create_issue: "Adding a task",
  resolve_issue: "Resolving a task",
  list_project_files: "Listing project files",
  read_project_file: "Reading a project file",
  list_automations: "Listing your automations",
  list_capabilities: "Listing your capabilities",
  get_profile: "Loading your profile",
  get_weather: "Checking the weather",
};

type CacheEnvelope = {
  readonly hit: boolean;
  readonly stale?: boolean;
};

type ReadCacheEntry = {
  readonly expiresAt: number;
  readonly value: unknown;
};

const READ_TOOL_CACHE_TTL_MS = Number(
  process.env.PEARL_READ_TOOL_CACHE_TTL_MS ?? 120_000,
);
const READ_TOOL_CACHE = new Map<string, ReadCacheEntry>();
const READ_TOOL_CACHE_KEYS_BY_USER = new Map<string, Set<string>>();

const googleAccountIdSchema = z
  .string()
  .nullish()
  .describe(
    "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
  );

const READ_ONLY_LOCAL_TOOLS = new Set<string>([
  "list_google_accounts",
  "list_mail_accounts",
  "get_gmail_mailbox_stats",
  "search_gmail_threads",
  "get_gmail_thread",
  "get_gmail_message",
  "list_gmail_labels",
  "list_gmail_drafts",
  "list_calendars",
  "list_calendar_events",
  "get_calendar_event",
  "list_drive_files",
  "read_drive_file",
  "transcribe_drive_audio",
  "list_apple_calendar_events",
  "list_apple_reminders",
  "search_apple_contacts",
  "web_search",
  "list_memories",
  "list_goals",
  "list_projects",
  "list_issues",
  "list_project_files",
  "read_project_file",
  "list_automations",
  "list_capabilities",
  "list_routines",
  "read_routine",
  "list_responsibilities",
  "read_responsibility",
  "list_wiki_pages",
  "search_wiki",
  "read_wiki_page",
  "get_profile",
  "search_github_repositories",
  "get_github_file_contents",
  "get_github_issue",
  "get_github_pull_request",
  "list_vercel_teams",
  "list_vercel_projects",
  "get_vercel_project",
  "list_vercel_deployments",
  "get_vercel_deployment",
  "list_vercel_project_domains",
  "get_weather",
  "search_shopping",
  "search_flights",
  "search_places",
  "search_hotels",
  "list_finance_accounts",
  "get_spend_summary",
  "search_finance_transactions",
]);

function stableStringify(value: unknown): string {
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  const objectValue = value as Record<string, unknown>;
  const keys = Object.keys(objectValue).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(objectValue[key])}`).join(",")}}`;
}

function attachCacheEnvelope<T>(value: T, envelope: CacheEnvelope): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return { ...(value as Record<string, unknown>), _cache: envelope } as T;
}

function invalidateUserReadToolCache(userId: string) {
  const keys = READ_TOOL_CACHE_KEYS_BY_USER.get(userId);
  if (!keys) return;
  for (const key of keys) READ_TOOL_CACHE.delete(key);
  READ_TOOL_CACHE_KEYS_BY_USER.delete(userId);
}

function wrapLocalToolsWithReadCache<T extends Record<string, unknown>>(
  userId: string,
  tools: T,
): T {
  const wrapped = { ...tools } as Record<string, unknown>;
  for (const [toolName, toolDef] of Object.entries(tools)) {
    if (!toolDef || typeof toolDef !== "object") continue;
    if (!("execute" in toolDef) || typeof (toolDef as { execute?: unknown }).execute !== "function") {
      continue;
    }
    const original = (toolDef as { execute: (input: unknown) => Promise<unknown> }).execute;
    const isReadOnly = READ_ONLY_LOCAL_TOOLS.has(toolName);
    wrapped[toolName] = {
      ...(toolDef as Record<string, unknown>),
      execute: async (input: unknown) => {
        if (!isReadOnly) {
          const output = await original(input);
          invalidateUserReadToolCache(userId);
          return output;
        }
        const bypass =
          Boolean((input as { forceRefresh?: unknown } | null)?.forceRefresh) ||
          Boolean((input as { bypassCache?: unknown } | null)?.bypassCache) ||
          READ_TOOL_CACHE_TTL_MS <= 0;
        const cacheKey = `${userId}:${toolName}:${stableStringify(input)}`;
        if (!bypass) {
          const hit = READ_TOOL_CACHE.get(cacheKey);
          if (hit && hit.expiresAt > Date.now()) {
            return attachCacheEnvelope(hit.value, { hit: true });
          }
        }
        const output = await original(input);
        if (!bypass) {
          READ_TOOL_CACHE.set(cacheKey, {
            value: output,
            expiresAt: Date.now() + READ_TOOL_CACHE_TTL_MS,
          });
          const userKeys = READ_TOOL_CACHE_KEYS_BY_USER.get(userId) ?? new Set<string>();
          userKeys.add(cacheKey);
          READ_TOOL_CACHE_KEYS_BY_USER.set(userId, userKeys);
        }
        return attachCacheEnvelope(output, { hit: false });
      },
    };
  }
  return wrapped as T;
}

function* areaPaths(
  node: AreaNode,
  ancestors: readonly string[] = [],
): Generator<readonly [string, string]> {
  const path = [...ancestors, node.name].join(" › ");
  yield [node.id, path] as const;
  for (const child of node.children) {
    yield* areaPaths(child, [...ancestors, node.name]);
  }
}

function memoryError(error: unknown): { readonly status: "error"; readonly error: string } {
  if (error instanceof MemoryInputError || error instanceof MemoryUnavailableError) {
    return { status: "error", error: error.message };
  }
  return {
    status: "error",
    error: error instanceof Error ? error.message : "Memory request failed.",
  };
}

async function resolveMailboxToken(
  userId: string,
  accountId?: string | null,
): Promise<
  | {
      readonly ok: true;
      readonly token: string;
      readonly emailLabel: string | null;
      readonly accountId: string | null;
    }
  | { readonly ok: false; readonly error: string }
> {
  try {
    const resolved = await getGmailTokenForMailbox(userId, accountId);
    return {
      ok: true,
      token: resolved.token,
      emailLabel: resolved.mailbox.emailLabel,
      accountId: resolved.mailbox.id,
    };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "Gmail token unavailable. Connect a mailbox in Settings → Email.",
    };
  }
}

/** Build the in-process tool set for one local-chat turn. */
export function createLocalChatTools(input: {
  readonly userId: string;
  readonly authMode: string;
  readonly memoryTurn?: { chatId: string; turnId: string; message: string };
  /** Active chat's Pearl project, if any — defaults list/read project files. */
  readonly chatProjectId?: string | null;
}) {
  const { userId, authMode } = input;
  const chatProjectId = input.chatProjectId?.trim() || null;
  const evidence = input.memoryTurn ? { chatId: input.memoryTurn.chatId, turnId: input.memoryTurn.turnId } : undefined;
  async function visibleMemories() {
    const snapshot = await listProfileMemory(authMode, userId);
    return eligibleFacts(snapshot.entries, chatProjectId);
  }

  function resolveProjectId(explicit?: string | null): string | null {
    const fromArg = explicit?.trim();
    if (fromArg) return fromArg;
    return chatProjectId;
  }

  const tools = {
    escalate: tool({
      description:
        "Open the full Pearl agent for this message. Call this instead of " +
        "answering only when the user needs send-email approval, wiki " +
        "write/delete, create/update goals, projects, or tasks/issues, " +
        "create/update/delete automations, write project files, browser, " +
        "desktop, sandbox, subagents, Drive, Sheets, Finances ledger, " +
        "GitHub/Vercel writes, image generation, billing/OAuth settings " +
        "actions, or other work outside the local tools. Do not escalate " +
        "for ordinary chat or local list/read tools (projects, goals, " +
        "issues, files, automations, capabilities, profile, wiki).",
      inputSchema: z.object({
        reason: z.string().optional(),
      }),
      execute: async () => ({ escalated: true }),
    }),

    list_google_accounts: tool({
      description:
        "List connected Google accounts and their accountId values. Use the chosen accountId with Calendar, Drive, Docs, Slides, Contacts, and Gmail tools when more than one account is connected.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const rows = await listGoogleAccountSummaries(userId);
          return {
            status: "ok" as const,
            accounts: rows.map(
              ({
                id,
                emailLabel,
                nickname,
                status,
                detail,
                legacyConnectionIds,
              }) => ({
                accountId: id,
                email: emailLabel,
                nickname,
                status,
                detail,
                legacyConnectionIds,
              }),
            ),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list Google accounts.",
          };
        }
      },
    }),

    list_mail_accounts: tool({
      description:
        "List connected Gmail mailboxes for this user (id and email label).",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const rows = await listMailAccounts(userId);
          const accounts = rows.map((row) => ({
            id: row.id,
            emailLabel: row.emailLabel,
            nickname: row.nickname,
          }));
          if (accounts.length === 0) {
            return {
              ...buildNotConnectedToolResult("gmail"),
              accounts: [],
              connect: getQuickConnectionPrompt("gmail"),
            };
          }
          return {
            status: "ok" as const,
            accounts,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list mail accounts.",
          };
        }
      },
    }),

    get_gmail_mailbox_stats: tool({
      description:
        "Read Gmail mailbox counters for unread messages and unread threads. " +
        "Use this for exact unread counts.",
      inputSchema: z.object({
        accountId: z.string().nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveMailboxToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("gmail", auth.error);
        try {
          const stats = await getGmailMailboxStats(auth.token);
          return {
            status: "ok" as const,
            accountId: auth.accountId,
            email: auth.emailLabel,
            stats,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error ? cause.message : "Mailbox stats failed.",
          };
        }
      },
    }),

    search_gmail_threads: tool({
      description:
        "Search Gmail threads with Gmail query syntax (is:unread, from:…). " +
        "Returns metadata and snippets — use get_gmail_thread for bodies. " +
        "resultSizeEstimate reflects matching threads, not message totals.",
      inputSchema: z.object({
        accountId: z.string().nullish(),
        query: z.string().nullish(),
        pageSize: z.number().int().min(1).max(20).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveMailboxToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("gmail", auth.error);
        try {
          const result = await searchGmailThreads(auth.token, {
            query: input.query ?? undefined,
            pageSize: input.pageSize ?? 10,
          });
          return {
            status: "ok" as const,
            accountId: auth.accountId,
            email: auth.emailLabel,
            ...result,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error ? cause.message : "Search failed.",
          };
        }
      },
    }),

    get_gmail_thread: tool({
      description: "Read a Gmail thread by id, including message bodies.",
      inputSchema: z.object({
        accountId: z.string().nullish(),
        threadId: z.string().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveMailboxToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("gmail", auth.error);
        try {
          const thread = await getGmailThread(auth.token, input.threadId);
          return {
            status: "ok" as const,
            accountId: auth.accountId,
            email: auth.emailLabel,
            thread,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error ? cause.message : "Read thread failed.",
          };
        }
      },
    }),

    get_gmail_message: tool({
      description: "Read a single Gmail message by id.",
      inputSchema: z.object({
        accountId: z.string().nullish(),
        messageId: z.string().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveMailboxToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("gmail", auth.error);
        try {
          const message = await getGmailMessage(auth.token, input.messageId);
          return {
            status: "ok" as const,
            accountId: auth.accountId,
            email: auth.emailLabel,
            message,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error ? cause.message : "Read message failed.",
          };
        }
      },
    }),

    list_gmail_labels: tool({
      description: "List Gmail labels for a connected mailbox.",
      inputSchema: z.object({
        accountId: z.string().nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveMailboxToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("gmail", auth.error);
        try {
          const labels = await listGmailLabels(auth.token);
          return {
            status: "ok" as const,
            accountId: auth.accountId,
            email: auth.emailLabel,
            labels,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "List labels failed.",
          };
        }
      },
    }),

    list_gmail_drafts: tool({
      description: "List Gmail drafts for a connected mailbox.",
      inputSchema: z.object({
        accountId: z.string().nullish(),
        pageSize: z.number().int().min(1).max(20).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveMailboxToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("gmail", auth.error);
        try {
          const drafts = await listGmailDrafts(
            auth.token,
            input.pageSize ?? 10,
          );
          return {
            status: "ok" as const,
            accountId: auth.accountId,
            email: auth.emailLabel,
            drafts,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "List drafts failed.",
          };
        }
      },
    }),

    create_gmail_draft: tool({
      description:
        "Create a Gmail draft (does not send). For sending mail that needs " +
        "approval, call escalate instead.",
      inputSchema: z.object({
        accountId: z.string().nullish(),
        to: z.string().min(1),
        cc: z.string().nullish(),
        bcc: z.string().nullish(),
        subject: z.string().min(1).max(998),
        body: z.string().min(1),
        threadId: z.string().nullish(),
        inReplyTo: z.string().nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveMailboxToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("gmail", auth.error);
        try {
          const draft = await createGmailDraft(auth.token, input);
          return {
            status: "ok" as const,
            accountId: auth.accountId,
            email: auth.emailLabel,
            draft,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Create draft failed.",
          };
        }
      },
    }),

    list_calendars: tool({
      description: "List the signed-in user's Google calendars.",
      inputSchema: z.object({
        accountId: googleAccountIdSchema,
      }),
      execute: async (input) => {
        const auth = await resolveCalendarToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
        try {
          const calendars = await listCalendars(auth.token);
          return { status: "ok" as const, calendars };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list calendars.",
          };
        }
      },
    }),

    list_calendar_events: tool({
      description:
        "List or search upcoming Google Calendar events. Prefer ISO-8601 " +
        "timeMin/timeMax. Defaults to the primary calendar.",
      inputSchema: z.object({
        accountId: googleAccountIdSchema,
        calendarId: z.string().nullish(),
        timeMin: z.string().nullish(),
        timeMax: z.string().nullish(),
        query: z.string().nullish(),
        maxResults: z.number().int().min(1).max(50).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveCalendarToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
        try {
          const events = await listCalendarEvents(auth.token, input);
          return { status: "ok" as const, events };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list events.",
          };
        }
      },
    }),

    get_calendar_event: tool({
      description: "Read one Google Calendar event by id.",
      inputSchema: z.object({
        accountId: googleAccountIdSchema,
        calendarId: z.string().nullish(),
        eventId: z.string().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveCalendarToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
        try {
          const event = await getCalendarEvent(auth.token, input);
          return { status: "ok" as const, event };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read event.",
          };
        }
      },
    }),

    list_drive_files: tool({
      description:
        "List recent files or search files in the signed-in user's Google Drive (read-only). Pass folderId to list the children of a folder.",
      inputSchema: z.object({
        accountId: googleAccountIdSchema,
        query: z.string().nullish(),
        folderId: z.string().nullish(),
        maxResults: z.number().int().min(1).max(50).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveDriveToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("drive", auth.error);
        try {
          const files = await listDriveFiles(auth.token, input);
          return { status: "ok" as const, files };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list Google Drive files.",
          };
        }
      },
    }),

    read_drive_file: tool({
      description:
        "Read metadata and text content of a Google Drive file by fileId (read-only). Exports Docs, Sheets, and Slides as plain text or CSV. Extracts text from PDFs. Audio files return metadata only; call transcribe_drive_audio to transcribe lyrics or speech.",
      inputSchema: z.object({
        accountId: googleAccountIdSchema,
        fileId: z.string().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveDriveToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("drive", auth.error);
        try {
          const result = await readDriveFileContent(auth.token, input.fileId);
          return { status: "ok" as const, ...result };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read Google Drive file.",
          };
        }
      },
    }),

    transcribe_drive_audio: tool({
      description:
        "Transcribe a Google Drive audio file (song demo, voice memo, recording) to text. This returns lyrics or speech, not a full mix or arrangement analysis.",
      inputSchema: z.object({
        accountId: googleAccountIdSchema,
        fileId: z.string().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveDriveToken(userId, input.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("drive", auth.error);
        try {
          const result = await transcribeDriveAudio(auth.token, input.fileId);
          return { status: "ok" as const, ...result };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not transcribe Google Drive audio.",
          };
        }
      },
    }),

    list_apple_calendar_events: tool({
      description:
        "List or search events synced from the user's iPhone Apple Calendar (EventKit).",
      inputSchema: z.object({
        timeMin: z.string().nullish(),
        timeMax: z.string().nullish(),
        calendarTitle: z.string().nullish(),
        query: z.string().nullish(),
        limit: z.number().int().min(1).max(100).nullish(),
      }),
      execute: async (input) => {
        const state = await getAppleSyncSourceState(userId, "calendar");
        if (!state?.enabled) {
          return {
            ...buildNotConnectedToolResult(
              "apple_calendar",
              "Apple Calendar is not enabled yet. Enable it in Pearl iOS Settings → Apple Calendar.",
            ),
            events: [],
          };
        }
        const events = await listSyncedAppleCalendarEvents(userId, input);
        return {
          status: "ok" as const,
          lastSyncedAt: state.lastSyncedAt?.toISOString() ?? null,
          events,
        };
      },
    }),

    list_apple_reminders: tool({
      description:
        "List or search reminders synced from the user's iPhone Apple Reminders app. Defaults to incomplete reminders.",
      inputSchema: z.object({
        completed: z.boolean().nullish(),
        listTitle: z.string().nullish(),
        query: z.string().nullish(),
        limit: z.number().int().min(1).max(150).nullish(),
      }),
      execute: async (input) => {
        const state = await getAppleSyncSourceState(userId, "reminders");
        if (!state?.enabled) {
          return {
            ...buildNotConnectedToolResult(
              "apple_reminders",
              "Apple Reminders is not enabled yet. Enable it in Pearl iOS Settings → Apple Reminders.",
            ),
            reminders: [],
          };
        }
        const reminders = await listSyncedAppleReminders(userId, {
          ...input,
          completed: input.completed ?? false,
        });
        return {
          status: "ok" as const,
          lastSyncedAt: state.lastSyncedAt?.toISOString() ?? null,
          reminders,
        };
      },
    }),

    search_apple_contacts: tool({
      description:
        "Search contacts synced from the user's iPhone Apple Contacts (name, email, phone, or company).",
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        limit: z.number().int().min(1).max(50).nullish(),
      }),
      execute: async (input) => {
        const state = await getAppleSyncSourceState(userId, "contacts");
        if (!state?.enabled) {
          return {
            ...buildNotConnectedToolResult(
              "apple_contacts",
              "Apple Contacts is not enabled yet. Enable it in Pearl iOS Settings → Apple Contacts.",
            ),
            contacts: [],
          };
        }
        const contacts = await searchSyncedAppleContacts(userId, input);
        return {
          status: "ok" as const,
          lastSyncedAt: state.lastSyncedAt?.toISOString() ?? null,
          contacts,
        };
      },
    }),

    web_search: gateway.tools.parallelSearch({
      mode: "fast",
      maxResults: 8,
    }) as unknown as Tool<unknown, unknown>,

    list_memories: tool({
      description:
        "List durable long-term memories (indexed facts and preferences) for " +
        "this user. Call when the user asks what you remember about them or " +
        "wants you to recall a saved preference — not for ordinary chat.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const entries = await visibleMemories();
          return { status: "ok" as const, total: entries.length, entries: entries.slice(0, 25) };
        } catch (error) {
          return memoryError(error);
        }
      },
    }),

    add_memory: tool({
      description:
        "Save a durable fact or preference to long-term memory. Use for " +
        "self-reflection takeaways the user wants remembered. Keep it one " +
        "short sentence.",
      inputSchema: z.object({
        text: z.string().min(1).max(2000),
      }),
      execute: async (toolInput) => {
        try {
          if (input.memoryTurn) checkEvidence(toolInput.text, input.memoryTurn.message);
          const snapshot = await mutateProfileMemory(authMode, userId, {
            type: "add", evidence, projectId: chatProjectId, source: "chat",
            text: toolInput.text,
          });
          return { status: "ok" as const, entry: snapshot.entry, notice: snapshot.notice };
        } catch (error) {
          return memoryError(error);
        }
      },
    }),

    update_memory: tool({
      description:
        "Rewrite an existing memory by index (from list_memories). Use when " +
        "a fact changed or a reflection should replace an older note.",
      inputSchema: z.object({
        index: z.number().int().min(0),
        text: z.string().min(1).max(2000),
      }),
      execute: async (toolInput) => {
        try {
          const entry = (await visibleMemories()).find(e => e.index === toolInput.index);
          if (!entry) throw new MemoryInputError("Memory not found.");
          if (input.memoryTurn) checkEvidence(toolInput.text, input.memoryTurn.message);
          const snapshot = await mutateProfileMemory(authMode, userId, {
            type: "update", evidence, expectedRevision: entry.revision,
            index: toolInput.index,
            text: toolInput.text,
          });
          return { status: "ok" as const, entry: snapshot.entry, notice: snapshot.notice };
        } catch (error) {
          return memoryError(error);
        }
      },
    }),

    remove_memory: tool({
      description:
        "Remove a durable memory by index (from list_memories) when it is " +
        "wrong or no longer wanted.",
      inputSchema: z.object({
        index: z.number().int().min(0),
      }),
      execute: async (toolInput) => {
        try {
          const entry = (await visibleMemories()).find(e => e.index === toolInput.index);
          if (!entry) throw new MemoryInputError("Memory not found.");
          const snapshot = await mutateProfileMemory(authMode, userId, {
            type: "remove", expectedRevision: entry.revision,
            index: toolInput.index,
          });
          return { status: "ok" as const, notice: snapshot.notice };
        } catch (error) {
          return memoryError(error);
        }
      },
    }),

    list_goals: tool({
      description:
        "List the user's Pearl goals (trackable outcomes: title, status, " +
        "target date, optional project). Defaults to active goals. Pass " +
        "status \"done\" or \"all\" when asked for completed ones. Optionally " +
        "scope with projectId or projectName. Use for \"what am I working " +
        "toward?\" — escalate to create or update goals.",
      inputSchema: z.object({
        status: z.enum(["active", "done", "all"]).optional(),
        projectId: z.string().optional(),
        projectName: z.string().max(120).optional(),
      }),
      execute: async (toolInput) => {
        try {
          let projectId: string | undefined;
          if (toolInput.projectId?.trim()) {
            const owned = await getProject(userId, toolInput.projectId.trim());
            if (!owned) {
              return {
                status: "error" as const,
                error: "Unknown project id.",
                goals: [] as const,
              };
            }
            projectId = owned.id;
          } else if (toolInput.projectName?.trim()) {
            const owned = await getProjectByName(
              userId,
              toolInput.projectName.trim(),
            );
            if (!owned) {
              return {
                status: "error" as const,
                error: "Unknown project name.",
                goals: [] as const,
              };
            }
            projectId = owned.id;
          }

          const rows = projectId
            ? await listProjectGoals(userId, projectId)
            : await listAllGoals(userId);
          const statusFilter = toolInput.status ?? "active";
          const goals = rows
            .filter((row) =>
              statusFilter === "all" ? true : row.status === statusFilter,
            )
            .map((row) => ({
              id: row.id,
              title: row.title,
              status: row.status,
              targetDate: row.targetDate,
              notes: row.notes,
              projectId: row.projectId,
              projectName: row.projectName,
            }));
          return { status: "ok" as const, goals };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list goals.",
            goals: [] as const,
          };
        }
      },
    }),

    list_projects: tool({
      description:
        "List the user's Pearl workspace projects (name, status, priority, " +
        "target date, open issue count). Not Vercel/GitHub projects — use " +
        "list_vercel_projects for those. Use for \"what projects do I have?\". " +
        "For Library files on a project use list_project_files / " +
        "read_project_file. Escalate to create or update a project.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const rows = await listProjects(userId);
          const counts = await listProjectIssueCounts(
            userId,
            rows.map((row) => row.id),
          );
          return {
            status: "ok" as const,
            projects: rows.map((row) => {
              const issue = counts.get(row.id);
              return {
                id: row.id,
                name: row.name,
                status: row.status,
                priority: row.priority,
                targetDate: row.targetDate,
                openIssueCount: issue?.openIssueCount ?? 0,
              };
            }),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list projects.",
            projects: [] as const,
          };
        }
      },
    }),

    list_issues: tool({
      description:
        "List the user's issues (open loops / tasks that need attention). " +
        "Defaults to active issues. Pass state \"dormant\" for parked items. " +
        "Use for \"what needs my attention?\". Escalate to create or resolve.",
      inputSchema: z.object({
        state: z.enum(["active", "dormant", "resolved"]).optional(),
      }),
      execute: async (toolInput) => {
        try {
          const [rows, tree] = await Promise.all([
            listOpenIssues(userId),
            listAreas(userId),
          ]);
          const pathById = new Map<string, string>();
          for (const node of tree) {
            for (const [id, path] of areaPaths(node)) {
              pathById.set(id, path);
            }
          }
          const today = todayIso();
          const issues = rows
            .map((row) => ({
              id: row.id,
              title: row.title,
              description: row.description,
              area: pathById.get(row.areaId) ?? row.areaName,
              state: issueState(row),
              dueDate: row.dueDate,
              reviewDate: row.reviewDate,
              overdue: row.dueDate !== null && row.dueDate < today,
            }))
            .filter(
              (issue) =>
                toolInput.state === undefined || issue.state === toolInput.state,
            )
            .sort((a, b) => {
              const rank = (issue: (typeof issues)[number]) =>
                issue.state === "dormant" ? 2 : issue.overdue ? 0 : 1;
              if (rank(a) !== rank(b)) return rank(a) - rank(b);
              return (a.dueDate ?? a.reviewDate ?? "9999-12-31") <
                (b.dueDate ?? b.reviewDate ?? "9999-12-31")
                ? -1
                : 1;
            });
          return { status: "ok" as const, issues };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list issues.",
            issues: [] as const,
          };
        }
      },
    }),

    list_project_files: tool({
      description:
        "List Library files linked to a Pearl project (id, title, pathname). " +
        "Defaults to the chat's project when attached. Pass projectId otherwise. " +
        "Then use read_project_file. Escalate to write or edit project files.",
      inputSchema: z.object({
        projectId: z.string().optional(),
      }),
      execute: async (toolInput) => {
        const projectId = resolveProjectId(toolInput.projectId);
        if (!projectId) {
          return {
            status: "error" as const,
            error:
              "No project given. Attach the chat to a project or pass projectId.",
            files: [] as const,
          };
        }
        try {
          const owned = await getProject(userId, projectId);
          if (!owned) {
            return {
              status: "error" as const,
              error: "Unknown project id.",
              files: [] as const,
            };
          }
          const files = await listProjectFiles(userId, projectId);
          return {
            status: "ok" as const,
            projectId,
            files: files.map((row) => ({
              id: row.id,
              title: row.title,
              pathname: row.pathname,
            })),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list project files.",
            files: [] as const,
          };
        }
      },
    }),

    read_project_file: tool({
      description:
        "Read a Pearl project markdown Library file. Pass artifactId from " +
        "list_project_files, or slug (+ projectId). Defaults to the chat's " +
        "project when attached. Escalate to write or edit.",
      inputSchema: z.object({
        artifactId: z.string().optional(),
        slug: z.string().optional(),
        projectId: z.string().optional(),
      }),
      execute: async (toolInput) => {
        const projectId = resolveProjectId(toolInput.projectId);
        if (!projectId) {
          return {
            status: "error" as const,
            error:
              "No project given. Attach the chat to a project or pass projectId.",
          };
        }
        try {
          const owned = await getProject(userId, projectId);
          if (!owned) {
            return { status: "error" as const, error: "Unknown project id." };
          }
          const file = toolInput.artifactId?.trim()
            ? await readProjectFileByArtifactId({
                userId,
                projectId,
                artifactId: toolInput.artifactId.trim(),
              })
            : toolInput.slug?.trim()
              ? await readProjectFileBySlug({
                  userId,
                  projectId,
                  slug: toolInput.slug.trim(),
                })
              : null;
          if (!file) {
            return {
              status: "error" as const,
              error:
                "File not found. Pass artifactId from list_project_files, or a slug.",
            };
          }
          return {
            status: "ok" as const,
            id: file.artifact.id,
            projectId,
            title: file.title,
            slug: file.slug,
            path: file.path,
            markdown: file.markdown,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read the project file.",
          };
        }
      },
    }),

    list_automations: tool({
      description:
        "List the user's Pearl automations (name, schedule summary, enabled). " +
        "Use for \"what automations do I have?\". Escalate to create, update, " +
        "enable/disable, or delete an automation.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const rows = await listAutomations(userId);
          return {
            status: "ok" as const,
            automations: rows.map((row) => ({
              id: row.id,
              name: row.name,
              enabled: row.enabled,
              triggerKind: row.triggerKind,
              scheduleSummary: row.scheduleSummary,
              timezone: row.timezone,
            })),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list automations.",
            automations: [] as const,
          };
        }
      },
    }),

    list_capabilities: tool({
      description:
        "List this user's capabilities — marketable skills, products, or " +
        "services they can sell. Defaults to active and exploring. Use for " +
        "offer / career questions. Escalate to save or archive capabilities.",
      inputSchema: z.object({
        kind: z.enum(["skill", "product", "service"]).optional(),
        status: z.enum(["active", "exploring", "archived"]).optional(),
      }),
      execute: async (toolInput) => {
        try {
          const statuses =
            toolInput.status !== undefined
              ? ([toolInput.status] as const)
              : undefined;
          const capabilities = await listCapabilitiesForPrincipal(
            { principalType: "user", principalId: userId },
            {
              kind: toolInput.kind,
              statuses,
            },
          );
          return { status: "ok" as const, capabilities };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list capabilities.",
            capabilities: [] as const,
          };
        }
      },
    }),

    list_routines: tool({
      description:
        "List Routines areas, routines (cadence, next due, last done, open task), and checklist templates. Does not include checklist steps — use read_routine.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const workspace = await loadRoutinesWorkspace(userId);
          return {
            status: "ok" as const,
            areas: workspace.areas.map((area) => ({
              id: area.id,
              name: area.name,
              routines: area.routines.map((routine) => ({
                id: routine.id,
                name: routine.name,
                cadence: routine.cadence,
                scheduleLabel: routine.scheduleLabel,
                nextDue: routine.nextDue,
                lastDoneAt: routine.lastDoneAt,
                lastDoneNote: routine.lastDoneNote,
                openIssueId: routine.openIssueId,
              })),
            })),
            templates: workspace.templates.map((template) => ({
              id: template.id,
              name: template.name,
            })),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list routines.",
          };
        }
      },
    }),

    read_routine: tool({
      description:
        "Read one routine or checklist template by id from list_routines. Returns the checklist and recent completion notes. Report only what comes back.",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async (input) => {
        try {
          const row = await readRoutine(userId, input.id.trim());
          if (!row) {
            return { status: "error" as const, error: "Routine not found." };
          }
          return { status: "ok" as const, routine: row };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read that routine.",
          };
        }
      },
    }),

    list_wiki_pages: tool({
      description: "List the user's Wiki page titles and ids.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const pages = await listWikiPages(userId);
          return {
            status: "ok" as const,
            pages: pages.map((page) => ({
              id: page.id,
              title: page.title,
              parentId: page.parentId,
            })),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list wiki pages.",
          };
        }
      },
    }),

    search_wiki: tool({
      description:
        "Search the user's Wiki by substring in titles and bodies. Then use " +
        "read_wiki_page for full content.",
      inputSchema: z.object({
        query: z.string().min(1),
      }),
      execute: async (input) => {
        try {
          const hits = await searchWiki(userId, input.query.trim());
          return {
            status: "ok" as const,
            hits: hits.map((hit) => ({
              id: hit.id,
              title: hit.title,
              snippet: hit.snippet,
              parentId: hit.parentId,
            })),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not search the wiki.",
          };
        }
      },
    }),

    read_wiki_page: tool({
      description: "Read a Wiki page by id (title and markdown body).",
      inputSchema: z.object({
        pageId: z.string().min(1),
      }),
      execute: async (input) => {
        try {
          const page = await getWikiPage(userId, input.pageId.trim());
          if (!page) {
            return { status: "error" as const, error: "Wiki page not found." };
          }
          return {
            status: "ok" as const,
            page: {
              id: page.id,
              title: page.title,
              markdown: page.markdown,
              parentId: page.parentId,
            },
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read the wiki page.",
          };
        }
      },
    }),

    get_profile: tool({
      description:
        "Read only the relevant profile fields for this user (default " +
        "displayName). Use for sizing, fit, home, or plan context when needed.",
      inputSchema: z
        .object({
          fields: z
            .array(z.enum([...PROFILE_FIELDS, "ageYears"]))
            .min(1)
            .max(PROFILE_FIELDS.length + 1)
            .optional(),
        })
        .strict(),
      execute: async (input) => {
        try {
          const result = await getProfileForPrincipal({
            principalType: "user",
            principalId: userId,
          }, input.fields as readonly ProfileReadField[] | undefined);
          return { success: true as const, ...result };
        } catch (cause) {
          return {
            success: false as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not load profile.",
          };
        }
      },
    }),

    search_github_repositories: tool({
      description:
        "Search GitHub repositories the signed-in user can see (GitHub search " +
        "syntax). Prefer this for finding repos by name or topic.",
      inputSchema: z.object({
        query: z.string().min(1),
        perPage: z.number().int().min(1).max(20).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveGithubToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("github", auth.error);
        try {
          const result = await searchGithubRepositories(auth.token, input);
          return { status: "ok" as const, ...result };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "GitHub search failed.",
          };
        }
      },
    }),

    get_github_file_contents: tool({
      description: "Read a file from a GitHub repository (text contents).",
      inputSchema: z.object({
        owner: z.string().min(1),
        repo: z.string().min(1),
        path: z.string().min(1),
        ref: z.string().nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveGithubToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("github", auth.error);
        try {
          const file = await getGithubFileContents(auth.token, input);
          return { status: "ok" as const, file };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read GitHub file.",
          };
        }
      },
    }),

    get_github_issue: tool({
      description: "Read a GitHub issue by owner/repo/number.",
      inputSchema: z.object({
        owner: z.string().min(1),
        repo: z.string().min(1),
        issueNumber: z.number().int().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveGithubToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("github", auth.error);
        try {
          const issue = await getGithubIssue(auth.token, input);
          return { status: "ok" as const, issue };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read GitHub issue.",
          };
        }
      },
    }),

    get_github_pull_request: tool({
      description: "Read a GitHub pull request by owner/repo/number.",
      inputSchema: z.object({
        owner: z.string().min(1),
        repo: z.string().min(1),
        pullNumber: z.number().int().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveGithubToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("github", auth.error);
        try {
          const pull = await getGithubPullRequest(auth.token, input);
          return { status: "ok" as const, pull };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read pull request.",
          };
        }
      },
    }),

    list_vercel_teams: tool({
      description:
        "List Vercel teams on the signed-in Connect grant, plus the username.",
      inputSchema: z.object({}),
      execute: async () => {
        const auth = await resolveVercelToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("vercel", auth.error);
        try {
          const result = await listVercelTeams(auth.token);
          return { status: "ok" as const, ...result };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list Vercel teams.",
          };
        }
      },
    }),

    list_vercel_projects: tool({
      description:
        "List Vercel projects. Pass teamId for a team account; omit for the " +
        "personal account. Call list_vercel_teams first when unsure.",
      inputSchema: z.object({
        teamId: z.string().nullish(),
        limit: z.number().int().min(1).max(50).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveVercelToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("vercel", auth.error);
        try {
          const result = await listVercelProjects(auth.token, input);
          return { status: "ok" as const, ...result };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list Vercel projects.",
          };
        }
      },
    }),

    get_vercel_project: tool({
      description: "Read one Vercel project by id.",
      inputSchema: z.object({
        projectId: z.string().min(1),
        teamId: z.string().nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveVercelToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("vercel", auth.error);
        try {
          const project = await getVercelProject(auth.token, input);
          return { status: "ok" as const, project };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read Vercel project.",
          };
        }
      },
    }),

    list_vercel_deployments: tool({
      description: "List recent deployments for a Vercel project.",
      inputSchema: z.object({
        projectId: z.string().min(1),
        teamId: z.string().nullish(),
        limit: z.number().int().min(1).max(20).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveVercelToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("vercel", auth.error);
        try {
          const deployments = await listVercelDeployments(auth.token, input);
          return { status: "ok" as const, deployments };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list deployments.",
          };
        }
      },
    }),

    get_vercel_deployment: tool({
      description: "Read one Vercel deployment by id/uid.",
      inputSchema: z.object({
        deploymentId: z.string().min(1),
        teamId: z.string().nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveVercelToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("vercel", auth.error);
        try {
          const deployment = await getVercelDeployment(auth.token, input);
          return { status: "ok" as const, deployment };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read deployment.",
          };
        }
      },
    }),

    list_vercel_project_domains: tool({
      description: "List domains for a Vercel project.",
      inputSchema: z.object({
        projectId: z.string().min(1),
        teamId: z.string().nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveVercelToken(userId);
        if (!auth.ok) return buildNotConnectedToolResult("vercel", auth.error);
        try {
          const domains = await listVercelProjectDomains(auth.token, input);
          return { status: "ok" as const, domains };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not list domains.",
          };
        }
      },
    }),

    get_weather: tool({
      description:
        "Current weather for a city. Always use this for weather questions; " +
        "do not use web_search for weather.",
      inputSchema: z.object({
        city: z.string().min(1),
      }),
      execute: async (input) => getLocalWeather(input.city),
    }),

    // -----------------------------------------------------------------------
    // Permissioned Job handoff (Quick Chat Assistant -> Full eve Job)
    // -----------------------------------------------------------------------

    propose_job_handoff: tool({
      description:
        "Propose handing off an autonomous, durable, or approval-gated task " +
        "to a full Pearl Job (eve session) and ask the user for permission " +
        "first. Use for cloud coding (sandbox edits, tests, PRs, Vercel " +
        "deploys, Neon migrations, Expo builds), proactive Parallel web " +
        "monitors / automations, deep multi-step research / prospecting lead " +
        "lists, live browser/desktop control, or irreversible external actions " +
        "(sending email, bulk mail ops, Slack posts, destructive deletes, " +
        "Plaid bank rules). Never call start_eve_session before the user confirms.",
      inputSchema: z.object({
        title: z
          .string()
          .min(1)
          .max(120)
          .describe("Short title for the Job card, e.g. 'Fix auth bug & open PR'."),
        summary: z
          .string()
          .min(1)
          .max(400)
          .describe("One-sentence summary of what the full Job will do."),
        prompt: z
          .string()
          .min(1)
          .max(4000)
          .describe(
            "Self-contained prompt with all context the new eve Job needs to start immediately once confirmed.",
          ),
        specialist: z
          .enum(QUICK_JOB_SPECIALISTS)
          .nullish()
          .describe(
            "Optional built-in specialist: coder, researcher, list-builder, updates, designer, or mail.",
          ),
        projectId: z.string().nullish(),
        reason: z
          .string()
          .min(1)
          .max(300)
          .describe("Brief explanation of why this needs a full Job."),
      }),
      execute: async (toolInput) => {
        const handoff: QuickJobHandoffProposal = {
          title: toolInput.title.trim(),
          summary: toolInput.summary.trim(),
          prompt: toolInput.prompt.trim(),
          specialist: toolInput.specialist ?? null,
          projectId: toolInput.projectId?.trim() || chatProjectId || null,
          reason: toolInput.reason.trim(),
        };
        return {
          status: "proposal_ready" as const,
          handoff,
        };
      },
    }),

    start_eve_session: tool({
      description:
        "Start a new full eve Job session with pendingUserMessage and return " +
        "its /chat/<id> link. ONLY call this AFTER the user has explicitly " +
        "confirmed starting a Job (for example 'yes, start it' or 'go ahead'). " +
        "Never call this on the first turn without explicit confirmation.",
      inputSchema: z.object({
        title: z.string().min(1).max(120),
        prompt: z
          .string()
          .min(1)
          .max(4000)
          .describe("Self-contained prompt passed as pendingUserMessage."),
        specialist: z.enum(QUICK_JOB_SPECIALISTS).nullish(),
        projectId: z.string().nullish(),
      }),
      execute: async (toolInput) => {
        try {
          const created = await createChat(userId, {
            pendingUserMessage: toolInput.prompt.trim(),
            builtinSpecialistKey: toolInput.specialist ?? null,
            projectId: toolInput.projectId?.trim() || chatProjectId || null,
          });
          const session: QuickStartedSession = {
            chatId: created.id,
            href: `/chat/${encodeURIComponent(created.id)}`,
            title: toolInput.title.trim(),
            specialist: toolInput.specialist ?? null,
          };
          return {
            status: "started" as const,
            chatId: session.chatId,
            href: session.href,
            title: session.title,
            session,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not start full Job session.",
          };
        }
      },
    }),

    // -----------------------------------------------------------------------
    // Parallel for Personal Agents (Structured live verticals)
    // -----------------------------------------------------------------------

    search_shopping: tool({
      description:
        "Search live products, prices, availability, and ratings across " +
        "retailers via Parallel Shopping. Prefer this over web_search when " +
        "the user is shopping for or comparing products to buy.",
      inputSchema: z.object({
        query: z.string().min(1).max(300),
        maxPrice: z.number().positive().nullish(),
        minPrice: z.number().nonnegative().nullish(),
        category: z.string().max(120).nullish(),
        maxResults: z.number().int().min(1).max(15).nullish(),
        currency: z.string().max(8).nullish(),
      }),
      execute: async (toolInput) => {
        if (!isParallelApiConfigured()) {
          return {
            status: "fallback_to_web_search" as const,
            error:
              "Structured shopping search is not configured yet (PARALLEL_API_KEY missing). Call web_search instead.",
          };
        }
        try {
          const data = await searchParallelShopping({
            query: toolInput.query,
            maxPrice: toolInput.maxPrice ?? undefined,
            minPrice: toolInput.minPrice ?? undefined,
            category: toolInput.category ?? undefined,
            maxResults: toolInput.maxResults ?? 8,
            currency: toolInput.currency ?? undefined,
          });
          return { status: "ok" as const, ...data };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Parallel shopping search failed.",
          };
        }
      },
    }),

    search_flights: tool({
      description:
        "Search live flights, airlines, schedules, stops, and fares via " +
        "Parallel Flights. Prefer this over web_search for flight lookups.",
      inputSchema: z.object({
        origin: z
          .string()
          .min(3)
          .max(10)
          .describe("Origin IATA airport/city code, e.g. SFO."),
        destination: z
          .string()
          .min(3)
          .max(10)
          .describe("Destination IATA airport/city code, e.g. HND or NRT."),
        departDate: z.string().min(8).describe("Departure date YYYY-MM-DD."),
        returnDate: z.string().min(8).nullish().describe("Optional return date YYYY-MM-DD."),
        passengers: z.number().int().min(1).max(9).nullish(),
        cabinClass: z
          .enum(["economy", "premium_economy", "business", "first"])
          .nullish(),
        maxStops: z.number().int().min(0).max(3).nullish(),
        maxResults: z.number().int().min(1).max(15).nullish(),
      }),
      execute: async (toolInput) => {
        if (!isParallelApiConfigured()) {
          return {
            status: "fallback_to_web_search" as const,
            error:
              "Structured flights search is not configured yet (PARALLEL_API_KEY missing). Call web_search instead.",
          };
        }
        try {
          const data = await searchParallelFlights({
            origin: toolInput.origin,
            destination: toolInput.destination,
            departDate: toolInput.departDate,
            returnDate: toolInput.returnDate ?? undefined,
            passengers: toolInput.passengers ?? 1,
            cabinClass: toolInput.cabinClass ?? undefined,
            maxStops: toolInput.maxStops ?? undefined,
            maxResults: toolInput.maxResults ?? 8,
          });
          return { status: "ok" as const, ...data };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Parallel flights search failed.",
          };
        }
      },
    }),

    search_places: tool({
      description:
        "Search local restaurants, cafes, businesses, hours, ratings, and " +
        "addresses via Parallel Places. Prefer this over web_search for local " +
        "recommendations and places.",
      inputSchema: z.object({
        query: z.string().min(1).max(300),
        location: z
          .string()
          .max(160)
          .nullish()
          .describe("City, neighborhood, or area (e.g. 'Mission District, San Francisco')."),
        openNow: z.boolean().nullish(),
        priceLevel: z.string().max(20).nullish(),
        maxResults: z.number().int().min(1).max(15).nullish(),
      }),
      execute: async (toolInput) => {
        if (!isParallelApiConfigured()) {
          return {
            status: "fallback_to_web_search" as const,
            error:
              "Structured places search is not configured yet (PARALLEL_API_KEY missing). Call web_search instead.",
          };
        }
        try {
          const data = await searchParallelPlaces({
            query: toolInput.query,
            location: toolInput.location ?? undefined,
            openNow: toolInput.openNow ?? undefined,
            priceLevel: toolInput.priceLevel ?? undefined,
            maxResults: toolInput.maxResults ?? 8,
          });
          return { status: "ok" as const, ...data };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Parallel places search failed.",
          };
        }
      },
    }),

    search_hotels: tool({
      description:
        "Search live hotels, nightly rates, availability, ratings, and " +
        "amenities via Parallel Hotels. Prefer this over web_search for " +
        "lodging lookups.",
      inputSchema: z.object({
        destination: z.string().min(1).max(160),
        checkIn: z.string().min(8).describe("Check-in date YYYY-MM-DD."),
        checkOut: z.string().min(8).describe("Check-out date YYYY-MM-DD."),
        guests: z.number().int().min(1).max(10).nullish(),
        maxPricePerNight: z.number().positive().nullish(),
        amenities: z.array(z.string().max(60)).max(10).nullish(),
        maxResults: z.number().int().min(1).max(15).nullish(),
      }),
      execute: async (toolInput) => {
        if (!isParallelApiConfigured()) {
          return {
            status: "fallback_to_web_search" as const,
            error:
              "Structured hotels search is not configured yet (PARALLEL_API_KEY missing). Call web_search instead.",
          };
        }
        try {
          const data = await searchParallelHotels({
            destination: toolInput.destination,
            checkIn: toolInput.checkIn,
            checkOut: toolInput.checkOut,
            guests: toolInput.guests ?? 1,
            maxPricePerNight: toolInput.maxPricePerNight ?? undefined,
            amenities: toolInput.amenities ?? undefined,
            maxResults: toolInput.maxResults ?? 8,
          });
          return { status: "ok" as const, ...data };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Parallel hotels search failed.",
          };
        }
      },
    }),

    // -----------------------------------------------------------------------
    // Pearl Finances (Plaid-linked ledger — read-only)
    // -----------------------------------------------------------------------

    list_finance_accounts: tool({
      description:
        "List the user's Pearl Finances accounts and linked bank feeds " +
        "(Plaid). Returns names, types, balances, and institution labels. " +
        "Archived accounts retain history, not current balances. Bank check and import times are separate. " +
        "Review does not verify a statement. Never invent balances.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!process.env.FINANCE_DATABASE_URL?.trim()) {
          return buildNotConnectedToolResult(
            "finances",
            "Pearl Finances is not configured on this deploy.",
          );
        }
        try {
          const { accounts, feeds, archivedAccounts } = await withUserDb(userId, () =>
            buildAccountsPayload(),
          );
          if (accounts.length === 0 && feeds.length === 0 && !archivedAccounts.length) {
            return buildNotConnectedToolResult("finances");
          }
          return {
            status: "ok" as const,
            archivedAccounts,
            accounts: accounts.map((a) => ({
              id: a.id,
              name: a.name,
              type: a.type,
              source: a.source,
              sourceLabel: a.sourceLabel,
              currency: a.currency,
              balance: a.balance,
              balanceLabel: a.balanceLabel,
              balanceAsOf: a.balanceAsOf,
              entityId: a.entityId,
              entityName: a.entityName,
              institutionName: a.institutionName,
              inboxCount: a.inboxCount,
              awaitingReviewCount: a.unclearedCount,
            })),
            feeds: feeds.map((f) => ({
              id: f.id,
              institutionName: f.institutionName,
              status: f.status,
              accountCount: f.accountCount,
              bankCheckedAt: f.lastSuccessfulUpdate,
              importedAt: f.lastSyncedAt,
              importIssues: f.reviewCount,
            })),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read Pearl Finances accounts.",
          };
        }
      },
    }),

    get_spend_summary: tool({
      description:
        "Summarize the user's lifestyle spend for a calendar month from Pearl " +
        "Finances (linked banks via Plaid). Returns categorized totals, " +
        "groups, and recurring bills. Never invent figures.",
      inputSchema: z.object({
        year: z
          .number()
          .int()
          .min(2000)
          .max(2100)
          .nullish()
          .describe("Calendar year; defaults to the current year."),
        month: z
          .number()
          .int()
          .min(1)
          .max(12)
          .nullish()
          .describe("Month 1–12; defaults to the current month."),
        accountId: z
          .string()
          .nullish()
          .describe("Optional finance account id to scope the summary."),
        entityId: z.string().nullish().describe("Optional entity id from list_finance_accounts."),
      }),
      execute: async (toolInput) => {
        if (!process.env.FINANCE_DATABASE_URL?.trim()) {
          return buildNotConnectedToolResult(
            "finances",
            "Pearl Finances is not configured on this deploy.",
          );
        }
        const now = currentYearMonth();
        const year = toolInput.year ?? now.year;
        const month = toolInput.month ?? now.month;
        try {
          const data = await withUserDb(userId, async () => {
            const count = await financePrisma.account.count();
            if (count === 0) return null;
            const summary = await getMonthSpendSummary({
              userId,
              year,
              month,
              accountId: toolInput.accountId ?? null,
              entityId: toolInput.entityId ?? null,
            });
            return {
              accountId: toolInput.accountId ?? null,
              entityId: toolInput.entityId ?? null,
              scope: "Posted USD lifestyle spend net of credits. Inbox is separate. The end date is exclusive.",
              year: summary.year,
              month: summary.month,
              label: summary.label,
              from: summary.from,
              to: summary.to,
              totalSpent: summary.totalSpent,
              totalSpentLabel: summary.totalSpentLabel,
              inboxSpent: summary.inboxSpent,
              inboxSpentLabel: summary.inboxSpentLabel,
              groups: summary.groups.map((g) => ({
                name: g.name,
                amount: g.amount,
              })),
              categories: summary.categories.slice(0, 25).map((c) => ({
                name: c.name,
                groupName: c.groupName,
                amount: c.amount,
              })),
              billsMonthlyBurn: summary.billsMonthlyBurn,
              billsMonthlyBurnLabel: summary.billsMonthlyBurnLabel,
              billsMonthPaid: summary.billsMonthPaid,
              billsMonthPaidLabel: summary.billsMonthPaidLabel,
              topBills: summary.bills.slice(0, 12).map((b) => ({
                name: b.name,
                amountLabel: b.amountLabel,
                monthlyExpectedLabel: b.monthlyExpectedLabel,
                cadence: b.cadence,
                nextDateLabel: b.nextDateLabel,
                categoryName: b.categoryName,
              })),
            };
          });
          if (!data) {
            return buildNotConnectedToolResult("finances");
          }
          return { status: "ok" as const, ...data };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not read Pearl Finances spend summary.",
          };
        }
      },
    }),

    search_finance_transactions: tool({
      description:
        "Search or list recent transactions from Pearl Finances (Plaid " +
        "ledger). Supports memo query, date range, account, type, and " +
        "inboxOnly (uncategorized) filters. A bank entry cannot establish tax year, jurisdiction " +
        "or payment purpose. Treat possible tax payments as unconfirmed. Never invent transactions.",
      inputSchema: z.object({
        q: z.string().nullish().describe("Memo / merchant substring to match."),
        from: z
          .string()
          .nullish()
          .describe("Inclusive start date (ISO date or datetime)."),
        to: z
          .string()
          .nullish()
          .describe("Exclusive end date (ISO date or datetime)."),
        accountId: z.string().nullish(),
        entityId: z.string().nullish().describe("Optional entity id from list_finance_accounts."),
        type: z.string().nullish(),
        inboxOnly: z
          .boolean()
          .nullish()
          .describe("When true, only uncategorized / inbox transactions."),
        limit: z.number().int().min(1).max(100).nullish(),
        cursor: z.string().nullish(),
      }),
      execute: async (toolInput) => {
        if (!process.env.FINANCE_DATABASE_URL?.trim()) {
          return buildNotConnectedToolResult(
            "finances",
            "Pearl Finances is not configured on this deploy.",
          );
        }
        const from = toolInput.from ? new Date(toolInput.from) : undefined;
        const to = toolInput.to ? new Date(toolInput.to) : undefined;
        if (from && Number.isNaN(from.getTime())) {
          return { status: "error" as const, error: "Invalid `from` date." };
        }
        if (to && Number.isNaN(to.getTime())) {
          return { status: "error" as const, error: "Invalid `to` date." };
        }
        try {
          const payload = await withUserDb(userId, async () => {
            const count = await financePrisma.account.count();
            if (count === 0) return null;
            return buildTransactionsPayload({
              q: toolInput.q ?? undefined,
              from,
              to,
              accountId: toolInput.accountId ?? undefined,
              entityId: toolInput.entityId ?? undefined,
              type: toolInput.type ?? undefined,
              inboxOnly: toolInput.inboxOnly ?? undefined,
              limit: toolInput.limit ?? 40,
              cursor: toolInput.cursor ?? undefined,
            });
          });
          if (!payload) {
            return buildNotConnectedToolResult("finances");
          }
          return {
            status: "ok" as const,
            items: payload.items.map((t) => ({
              id: t.id,
              date: t.date,
              memo: t.memo,
              amount: t.amount,
              amountLabel: t.amountLabel,
              type: t.type,
              account: t.account,
              category: t.category
                ? {
                    name: t.category.name,
                    groupName: t.category.groupName,
                    slug: t.category.slug,
                  }
                : null,
              merchant: t.merchant,
              bill: t.bill,
              pending: t.pending,
              status: t.status === "cleared" ? "reviewed" : t.status,
              bankReview: t.plaidReviewReason,
            })),
            nextCursor: payload.nextCursor,
            hasMore: payload.hasMore,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not search Pearl Finances transactions.",
          };
        }
      },
    }),

    // -----------------------------------------------------------------------
    // Quick personal writes (reversible)
    // -----------------------------------------------------------------------

    create_issue: tool({
      description:
        "Create a task / open loop (issue) in the user's Pearl Tasks list. " +
        "Defaults areaName to 'General' if none is specified.",
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        description: z.string().max(20_000).nullish(),
        areaName: z.string().max(120).nullish(),
        areaId: z.string().nullish(),
        projectName: z.string().max(120).nullish(),
        projectId: z.string().nullish(),
        goalId: z.string().nullish(),
        dueDate: z.string().nullish(),
        reviewDate: z.string().nullish(),
      }),
      execute: async (toolInput) => {
        try {
          const title = toolInput.title.trim();
          let areaId: string | undefined;
          if (toolInput.areaId?.trim()) {
            const known = await getArea(userId, toolInput.areaId.trim());
            if (!known) {
              return { status: "error" as const, error: "Unknown area id." };
            }
            areaId = known.id;
          } else {
            const name = toolInput.areaName?.trim() || "General";
            const existing = await findAreaByName(userId, name);
            areaId = existing?.id ?? (await createArea(userId, name)).id;
          }

          let projectId: string | null = null;
          if (toolInput.projectId?.trim()) {
            const known = await getProject(userId, toolInput.projectId.trim());
            if (!known) {
              return { status: "error" as const, error: "Unknown project id." };
            }
            projectId = known.id;
          } else if (toolInput.projectName?.trim()) {
            const known = await getProjectByName(
              userId,
              toolInput.projectName.trim(),
            );
            if (!known) {
              return {
                status: "error" as const,
                error: "Unknown project name.",
              };
            }
            projectId = known.id;
          }

          let goalId: string | null = null;
          if (toolInput.goalId?.trim()) {
            const known = await getGoal(userId, toolInput.goalId.trim());
            if (!known) {
              return { status: "error" as const, error: "Unknown goal id." };
            }
            goalId = known.id;
            if (!projectId && known.projectId) projectId = known.projectId;
          }

          const issue = await createIssue(userId, {
            title,
            description: toolInput.description?.trim() || null,
            areaId,
            projectId,
            goalId,
            dueDate: toolInput.dueDate ?? null,
            reviewDate: toolInput.reviewDate ?? null,
          });
          return {
            status: "ok" as const,
            issue: {
              id: issue.id,
              title: issue.title,
              area: issue.areaName,
              projectId: issue.projectId,
              goalId: issue.goalId,
              dueDate: issue.dueDate,
              reviewDate: issue.reviewDate,
            },
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not create task.",
          };
        }
      },
    }),

    resolve_issue: tool({
      description:
        "Mark one of the user's open tasks (issues) as resolved by id. Call " +
        "list_issues first to get the exact issueId.",
      inputSchema: z.object({
        issueId: z.string().min(1),
      }),
      execute: async (toolInput) => {
        try {
          const open = await listOpenIssues(userId);
          const match = open.find((row) => row.id === toolInput.issueId.trim());
          if (!match) {
            return {
              status: "error" as const,
              error: "No open task with that id. List tasks first.",
            };
          }
          await resolveIssue(userId, match.id);
          return {
            status: "ok" as const,
            resolved: match.title,
            area: match.areaName,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not resolve task.",
          };
        }
      },
    }),

    create_goal: tool({
      description:
        "Create a goal on Pearl's Goals list (title, optional targetDate " +
        "YYYY-MM-DD, optional notes, optional project).",
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        notes: z.string().max(20_000).nullish(),
        targetDate: z.string().nullish(),
        projectName: z.string().max(120).nullish(),
        projectId: z.string().nullish(),
      }),
      execute: async (toolInput) => {
        try {
          let projectId: string | null = null;
          let projectName: string | null = null;
          if (toolInput.projectId?.trim()) {
            const known = await getProject(userId, toolInput.projectId.trim());
            if (!known) {
              return { status: "error" as const, error: "Unknown project id." };
            }
            projectId = known.id;
            projectName = known.name;
          } else if (toolInput.projectName?.trim()) {
            const known = await getProjectByName(
              userId,
              toolInput.projectName.trim(),
            );
            if (!known) {
              return {
                status: "error" as const,
                error: "Unknown project name.",
              };
            }
            projectId = known.id;
            projectName = known.name;
          }
          const goal = await createGoal(userId, {
            title: toolInput.title.trim(),
            projectId,
            targetDate: toolInput.targetDate ?? null,
            notes: toolInput.notes?.trim() || null,
          });
          return {
            status: "ok" as const,
            goal: {
              id: goal.id,
              title: goal.title,
              status: goal.status,
              targetDate: goal.targetDate,
              notes: goal.notes,
              projectId: goal.projectId,
              projectName: goal.projectName ?? projectName,
            },
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not create goal.",
          };
        }
      },
    }),

    update_goal: tool({
      description:
        "Update one of the user's goals (title, status active|done, " +
        "targetDate, notes, or project). Call list_goals first to find goalId.",
      inputSchema: z.object({
        goalId: z.string().min(1),
        title: z.string().max(200).nullish(),
        status: z.enum(["active", "done"]).nullish(),
        targetDate: z.string().nullish(),
        notes: z.string().max(20_000).nullish(),
        projectId: z.string().nullish(),
        projectName: z.string().max(120).nullish(),
      }),
      execute: async (toolInput) => {
        try {
          const existing = await getGoal(userId, toolInput.goalId.trim());
          if (!existing) {
            return {
              status: "error" as const,
              error: "No goal with that id. List goals first.",
            };
          }
          let projectId: string | null | undefined;
          if (toolInput.projectId !== undefined) {
            if (toolInput.projectId === null || !toolInput.projectId.trim()) {
              projectId = null;
            } else {
              const known = await getProject(
                userId,
                toolInput.projectId.trim(),
              );
              if (!known) {
                return {
                  status: "error" as const,
                  error: "Unknown project id.",
                };
              }
              projectId = known.id;
            }
          } else if (toolInput.projectName !== undefined) {
            if (
              toolInput.projectName === null ||
              !toolInput.projectName.trim()
            ) {
              projectId = null;
            } else {
              const known = await getProjectByName(
                userId,
                toolInput.projectName.trim(),
              );
              if (!known) {
                return {
                  status: "error" as const,
                  error: "Unknown project name.",
                };
              }
              projectId = known.id;
            }
          }
          const goal = await updateGoal(userId, existing.id, {
            ...(toolInput.title ? { title: toolInput.title.trim() } : {}),
            ...(toolInput.status ? { status: toolInput.status } : {}),
            ...(toolInput.targetDate !== undefined
              ? { targetDate: toolInput.targetDate }
              : {}),
            ...(toolInput.notes !== undefined
              ? { notes: toolInput.notes }
              : {}),
            ...(projectId !== undefined ? { projectId } : {}),
          });
          return { status: "ok" as const, goal };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not update goal.",
          };
        }
      },
    }),

    write_wiki_page: tool({
      description:
        "Create or update a personal Wiki page in Pearl. Pass title and " +
        "markdown; pass pageId from list_wiki_pages to update an existing page.",
      inputSchema: z.object({
        pageId: z.string().nullish(),
        parentId: z.string().nullish(),
        title: z.string().max(200).nullish(),
        markdown: z.string(),
      }),
      execute: async (toolInput) => {
        const title = toolInput.title?.trim() || "Untitled";
        const markdown = toolInput.markdown ?? "";
        try {
          if (toolInput.pageId?.trim()) {
            const existing = await getWikiPage(
              userId,
              toolInput.pageId.trim(),
            );
            if (!existing) {
              return {
                status: "error" as const,
                error: "Wiki page not found.",
              };
            }
            const result = await saveWikiPage(userId, existing.id, {
              title,
              markdown,
              expectedVersion: existing.version,
              actor: "agent",
              forceNewRevision: true,
            });
            if (!result.ok) {
              return {
                status: "error" as const,
                error: "Wiki page changed while saving; read it again and retry.",
              };
            }
            return {
              status: "ok" as const,
              id: result.page.id,
              title: result.page.title,
              version: result.page.version,
              created: false,
            };
          }
          const created = await createWikiPage(userId, {
            title,
            markdown,
            parentId: toolInput.parentId?.trim() || null,
            actor: "agent",
          });
          return {
            status: "ok" as const,
            id: created.id,
            title: created.title,
            version: created.version,
            created: true,
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not save wiki page.",
          };
        }
      },
    }),

    create_calendar_event: tool({
      description:
        "Create an event on the signed-in user's Google Calendar when they " +
        "explicitly ask to add or schedule an event.",
      inputSchema: z.object({
        accountId: googleAccountIdSchema,
        calendarId: z.string().nullish(),
        summary: z.string().min(1).max(500),
        start: z
          .string()
          .min(1)
          .describe("ISO-8601 dateTime or YYYY-MM-DD for all-day."),
        end: z
          .string()
          .min(1)
          .describe("ISO-8601 dateTime or YYYY-MM-DD for all-day."),
        allDay: z.boolean().nullish(),
        timeZone: z.string().nullish(),
        description: z.string().nullish(),
        location: z.string().nullish(),
        attendees: z.array(z.string().email()).nullish(),
      }),
      execute: async (toolInput) => {
        const auth = await resolveCalendarToken(userId, toolInput.accountId);
        if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
        try {
          const event = await createCalendarEvent(auth.token, {
            calendarId: toolInput.calendarId,
            summary: toolInput.summary,
            start: toolInput.start,
            end: toolInput.end,
            allDay: toolInput.allDay,
            timeZone: toolInput.timeZone,
            description: toolInput.description,
            location: toolInput.location,
            attendees: toolInput.attendees,
          });
          return { status: "ok" as const, event };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not create Google Calendar event.",
          };
        }
      },
    }),

    create_apple_reminder: tool({
      description:
        "Queue creating a reminder in the user's iPhone Apple Reminders app.",
      inputSchema: z.object({
        title: z.string().min(1).max(300),
        notes: z.string().max(2000).nullish(),
        dueAt: z.string().nullish(),
        listId: z.string().nullish(),
        listTitle: z.string().nullish(),
      }),
      execute: async (toolInput) => {
        const state = await getAppleSyncSourceState(userId, "reminders");
        if (!state?.enabled) {
          return buildNotConnectedToolResult("apple_reminders");
        }
        const action = await enqueueAppleDeviceAction(
          userId,
          "create_reminder",
          {
            title: toolInput.title.trim(),
            notes: toolInput.notes?.trim() || null,
            dueAt: toolInput.dueAt?.trim() || null,
            listId: toolInput.listId?.trim() || null,
            listTitle: toolInput.listTitle?.trim() || null,
          },
        );
        return {
          status: "queued" as const,
          actionId: action.id,
          title: toolInput.title.trim(),
          message:
            "Queued for your iPhone. Pearl will add it to Apple Reminders when the app syncs.",
        };
      },
    }),

    complete_apple_reminder: tool({
      description:
        "Queue marking an Apple Reminder completed (or reopening it) on the " +
        "user's iPhone. Call list_apple_reminders first to get reminderId.",
      inputSchema: z.object({
        reminderId: z.string().min(1),
        title: z.string().nullish(),
        completed: z.boolean().nullish(),
      }),
      execute: async (toolInput) => {
        const state = await getAppleSyncSourceState(userId, "reminders");
        if (!state?.enabled) {
          return buildNotConnectedToolResult("apple_reminders");
        }
        const action = await enqueueAppleDeviceAction(
          userId,
          "complete_reminder",
          {
            reminderId: toolInput.reminderId.trim(),
            completed: toolInput.completed ?? true,
          },
        );
        return {
          status: "queued" as const,
          actionId: action.id,
          reminderId: toolInput.reminderId.trim(),
          completed: toolInput.completed ?? true,
        };
      },
    }),

    create_apple_calendar_event: tool({
      description:
        "Queue creating a calendar event in the user's iPhone Apple Calendar.",
      inputSchema: z.object({
        title: z.string().min(1).max(300),
        startAt: z.string().min(1).describe("ISO-8601 start date/time."),
        endAt: z.string().min(1).describe("ISO-8601 end date/time."),
        allDay: z.boolean().nullish(),
        location: z.string().max(500).nullish(),
        notes: z.string().max(2000).nullish(),
        calendarId: z.string().nullish(),
      }),
      execute: async (toolInput) => {
        const state = await getAppleSyncSourceState(userId, "calendar");
        if (!state?.enabled) {
          return buildNotConnectedToolResult("apple_calendar");
        }
        const action = await enqueueAppleDeviceAction(
          userId,
          "create_calendar_event",
          {
            title: toolInput.title.trim(),
            startAt: toolInput.startAt.trim(),
            endAt: toolInput.endAt.trim(),
            allDay: Boolean(toolInput.allDay),
            location: toolInput.location?.trim() || null,
            notes: toolInput.notes?.trim() || null,
            calendarId: toolInput.calendarId?.trim() || null,
          },
        );
        return {
          status: "queued" as const,
          actionId: action.id,
          title: toolInput.title.trim(),
        };
      },
    }),

    // -----------------------------------------------------------------------
    // Local image generation (AI SDK generateImage via Gateway ZDR)
    // -----------------------------------------------------------------------

    generate_image: tool({
      description:
        "Generate a single image from a prompt directly in quick chat and " +
        "return a signed URL to embed as markdown (`![alt](url)`). Use for " +
        "illustrations, mockups, concept art, and visual brainstorming.",
      inputSchema: z.object({
        prompt: z.string().min(3).max(2000),
        aspectRatio: z
          .enum(["1:1", "16:9", "9:16", "4:3", "3:4"])
          .nullish()
          .describe("Optional aspect ratio."),
      }),
      execute: async (toolInput) => {
        try {
          const callOptions = {
            model: DEFAULT_IMAGE_MODEL,
            prompt: toolInput.prompt.trim(),
            n: 1 as const,
            providerOptions: {
              gateway: PEARL_ROUTINE_GATEWAY_OPTIONS,
            },
            ...(toolInput.aspectRatio
              ? { aspectRatio: toolInput.aspectRatio as `${number}:${number}` }
              : {}),
          };
          let result: Awaited<ReturnType<typeof generateImage>>;
          try {
            result = await generateImage(callOptions);
          } catch (firstError) {
            const msg =
              firstError instanceof Error
                ? firstError.message
                : String(firstError);
            if (!toolInput.aspectRatio || !/422|unprocessable|aspect/i.test(msg)) {
              throw firstError;
            }
            result = await generateImage({
              model: DEFAULT_IMAGE_MODEL,
              prompt: toolInput.prompt.trim(),
              n: 1 as const,
              providerOptions: {
                gateway: PEARL_ROUTINE_GATEWAY_OPTIONS,
              },
            });
          }
          const bytes = result.image.uint8Array;
          const mediaType = result.image.mediaType || "image/png";
          const ext = mediaType.includes("jpeg")
            ? "jpg"
            : mediaType.includes("webp")
              ? "webp"
              : "png";
          const pathname = `quick-images/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
          const blob = await putPrivateBlob(pathname, Buffer.from(bytes), {
            addRandomSuffix: false,
            allowOverwrite: true,
            contentType: mediaType,
          });
          return {
            status: "ok" as const,
            url: blob.url,
            downloadUrl: blob.downloadUrl,
            pathname: blob.pathname,
            model: DEFAULT_IMAGE_MODEL,
            prompt: toolInput.prompt.trim(),
          };
        } catch (cause) {
          return {
            status: "error" as const,
            error:
              cause instanceof Error
                ? cause.message
                : "Could not generate image.",
          };
        }
      },
    }),
  };
  const compatibilityTools = {
    ...tools,
    // Deprecated aliases retained for durable quick-chat sessions.
    list_responsibilities: tools.list_routines,
    read_responsibility: tools.read_routine,
  };
  return wrapLocalToolsWithReadCache(userId, compatibilityTools);
}

export type LocalChatTools = ReturnType<typeof createLocalChatTools>;
