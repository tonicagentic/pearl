/**
 * AI SDK tools for the session-free local chat path.
 * Call app helpers with the signed-in user id — never eve defineTool / ctx.session.
 */

import { tool } from "ai";
import { z } from "zod";

import {
  getAppleSyncSourceState,
  listSyncedAppleCalendarEvents,
  listSyncedAppleReminders,
  searchSyncedAppleContacts,
} from "@/lib/apple-sync/store";
import {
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
import { localWebSearch } from "@/lib/agent/exa-search";
import {
  createGmailDraft,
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
  getVercelDeployment,
  getVercelProject,
  listVercelDeployments,
  listVercelProjectDomains,
  listVercelProjects,
  listVercelTeams,
  resolveVercelToken,
} from "@/lib/agent/vercel-api";
import {
  buildNotConnectedToolResult,
  getQuickConnectionPrompt,
} from "@/lib/chat/connection-prompt";
import { getLocalWeather } from "@/lib/agent/weather-api";
import { getProfileForPrincipal } from "@/agent/lib/user-profile";
import { listCapabilitiesForPrincipal } from "@/agent/lib/capabilities";
import { listAutomations } from "@/lib/automations/store";
import {
  listAreas,
  listOpenIssues,
  type AreaNode,
} from "@/lib/db/issues";
import {
  listAllGoals,
  listProjectGoals,
} from "@/lib/db/project-goals";
import {
  getProject,
  getProjectByName,
  listProjectIssueCounts,
  listProjects,
} from "@/lib/db/projects";
import { getWikiPage, listWikiPages, searchWiki } from "@/lib/db/wiki";
import { issueState, todayIso } from "@/lib/issues";
import {
  getGmailTokenForMailbox,
  listMailAccounts,
} from "@/lib/mail/accounts";
import {
  listProfileMemory,
  MemoryUnavailableError,
  mutateProfileMemory,
} from "@/lib/memory/profile-document";
import { MemoryInputError } from "@/lib/memory/file-document";
import {
  listProjectFiles,
  readProjectFileByArtifactId,
  readProjectFileBySlug,
} from "@/lib/project-files";

export const LOCAL_CHAT_TOOL_LABELS: Readonly<Record<string, string>> = {
  escalate: "Opening full agent",
  list_mail_accounts: "Checking your mailboxes",
  search_gmail_threads: "Checking your mail",
  get_gmail_thread: "Reading a thread",
  get_gmail_message: "Reading a message",
  list_gmail_labels: "Listing mail labels",
  list_gmail_drafts: "Listing drafts",
  create_gmail_draft: "Creating a draft",
  list_calendars: "Checking your calendars",
  list_calendar_events: "Checking your calendar",
  get_calendar_event: "Reading an event",
  list_drive_files: "Searching Google Drive",
  read_drive_file: "Reading a Drive file",
  list_apple_calendar_events: "Checking your Apple Calendar",
  list_apple_reminders: "Checking your Apple Reminders",
  search_apple_contacts: "Searching your contacts",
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
  list_memories: "Reading your memories",
  add_memory: "Saving a memory",
  update_memory: "Updating a memory",
  remove_memory: "Removing a memory",
  list_wiki_pages: "Listing wiki pages",
  search_wiki: "Searching the wiki",
  read_wiki_page: "Reading a wiki page",
  list_goals: "Checking your goals",
  list_projects: "Listing your projects",
  list_issues: "Checking your tasks",
  list_project_files: "Listing project files",
  read_project_file: "Reading a project file",
  list_automations: "Listing your automations",
  list_capabilities: "Listing your capabilities",
  get_profile: "Loading your profile",
  get_weather: "Checking the weather",
};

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
  /** Active chat's Pearl project, if any — defaults list/read project files. */
  readonly chatProjectId?: string | null;
}) {
  const { userId, authMode } = input;
  const chatProjectId = input.chatProjectId?.trim() || null;

  function resolveProjectId(explicit?: string | null): string | null {
    const fromArg = explicit?.trim();
    if (fromArg) return fromArg;
    return chatProjectId;
  }

  return {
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

    search_gmail_threads: tool({
      description:
        "Search Gmail threads with Gmail query syntax (is:unread, from:…). " +
        "Returns metadata and snippets — use get_gmail_thread for bodies.",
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
      inputSchema: z.object({}),
      execute: async () => {
        const auth = await resolveCalendarToken(userId);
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
        calendarId: z.string().nullish(),
        timeMin: z.string().nullish(),
        timeMax: z.string().nullish(),
        query: z.string().nullish(),
        maxResults: z.number().int().min(1).max(50).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveCalendarToken(userId);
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
        calendarId: z.string().nullish(),
        eventId: z.string().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveCalendarToken(userId);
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
        "List recent files or search files in the signed-in user's Google Drive (read-only).",
      inputSchema: z.object({
        query: z.string().nullish(),
        maxResults: z.number().int().min(1).max(50).nullish(),
      }),
      execute: async (input) => {
        const auth = await resolveDriveToken(userId);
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
        "Read metadata and text content of a Google Drive file by fileId (read-only). Exports Docs, Sheets, and Slides as plain text or CSV.",
      inputSchema: z.object({
        fileId: z.string().min(1),
      }),
      execute: async (input) => {
        const auth = await resolveDriveToken(userId);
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

    web_search: tool({
      description:
        "Search the public web for current information. Use when the user " +
        "needs live or external public facts and no more specific local tool " +
        "(mail, calendar, wiki, GitHub, Vercel, profile, memories, weather) " +
        "applies. Not for ordinary chat or stable general knowledge.",
      inputSchema: z.object({
        query: z.string().min(1),
        numResults: z.number().int().min(1).max(10).nullish(),
      }),
      execute: async (toolInput) =>
        localWebSearch({
          userId,
          query: toolInput.query,
          numResults: toolInput.numResults,
        }),
    }),

    list_memories: tool({
      description:
        "List durable long-term memories (indexed facts and preferences) for " +
        "this user. Call when the user asks what you remember about them or " +
        "wants you to recall a saved preference — not for ordinary chat.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const snapshot = await listProfileMemory(authMode, userId);
          return { status: "ok" as const, ...snapshot };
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
          const snapshot = await mutateProfileMemory(authMode, userId, {
            type: "add",
            text: toolInput.text,
          });
          return { status: "ok" as const, ...snapshot };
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
          const snapshot = await mutateProfileMemory(authMode, userId, {
            type: "update",
            index: toolInput.index,
            text: toolInput.text,
          });
          return { status: "ok" as const, ...snapshot };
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
          const snapshot = await mutateProfileMemory(authMode, userId, {
            type: "remove",
            index: toolInput.index,
          });
          return { status: "ok" as const, ...snapshot };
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
        "Load this user's structured profile (name, sizing, home, plan " +
        "preferences). Call when identity context matters — not every turn.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const result = await getProfileForPrincipal({
            principalType: "user",
            principalId: userId,
          });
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
  };
}

export type LocalChatTools = ReturnType<typeof createLocalChatTools>;
