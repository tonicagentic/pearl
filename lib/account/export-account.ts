import { desc, eq } from "drizzle-orm";
import JSZip from "jszip";

import { listUserActivity, type ActivityItem } from "../activity/log.ts";
import {
  decryptNullableUserField,
  decryptUserField,
  getUserDataKeyIfPresent,
} from "../crypto/user-envelope.ts";
import { db } from "../db/client.ts";
import {
  area,
  capability,
  chat,
  conceptSchema,
  customAgent,
  issue,
  libraryQuote,
  pearlAutomation,
  project,
  projectGoal,
  projectLink,
  projectNote,
  projectUpdate,
  taskList,
  userProfile,
  userSkill,
} from "../db/schema.ts";
import { buildWikiExport } from "../db/wiki.ts";
import { loadProfileFacts } from "../memory/profile-document.ts";
import { formatMemoryDocument } from "../memory/file-document.ts";
import type { FactState } from "../memory/facts.ts";
import type { AuthMode, Viewer } from "../chat/types.ts";

export type ExportArchivePayload = {
  readonly exportedAt: string;
  readonly viewer: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
  };
  readonly profile: Record<string, unknown> | null;
  readonly memoryMarkdown: string | null;
  readonly memory?: FactState;
  readonly areas: readonly Record<string, unknown>[];
  readonly issues: readonly Record<string, unknown>[];
  readonly taskLists: readonly Record<string, unknown>[];
  readonly projects: readonly Record<string, unknown>[];
  readonly goals: readonly Record<string, unknown>[];
  readonly updates: readonly Record<string, unknown>[];
  readonly links: readonly Record<string, unknown>[];
  readonly notes: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly markdown: string;
    readonly projectId: string | null;
    readonly updatedAt: string;
  }>;
  readonly quotes: readonly Record<string, unknown>[];
  readonly wikiFiles: ReadonlyArray<{
    readonly path: string;
    readonly markdown: string;
  }>;
  readonly chats: readonly Record<string, unknown>[];
  readonly customAgents: readonly Record<string, unknown>[];
  readonly automations: readonly Record<string, unknown>[];
  readonly capabilities: readonly Record<string, unknown>[];
  readonly conceptSchemas: readonly Record<string, unknown>[];
  readonly skills: readonly Record<string, unknown>[];
  readonly activity: readonly ActivityItem[];
};

/** Pure archive builder: maps structured user data to deterministic ZIP entries. */
export function buildExportArchiveEntries(
  payload: ExportArchivePayload,
): ReadonlyArray<{ readonly path: string; readonly content: string }> {
  const entries: Array<{ readonly path: string; readonly content: string }> = [];
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

  entries.push({
    path: "README.md",
    content: [
      "# Pearl Data Export",
      "",
      `- Exported at: ${payload.exportedAt}`,
      `- Account: ${payload.viewer.name} (${payload.viewer.email})`,
      "",
      "## Contents",
      "- `account/` — profile fields and long-term memory (`memory.md`)",
      "- `projects/` — projects, goals, updates, links, and documents (`notes/*.md`)",
      "- `tasks/` — life areas, open/resolved tasks, and reusable checklists",
      "- `library/` — saved quotes",
      "- `wiki/` — decrypted Markdown export of your Wiki pages",
      "- `agents/` — custom agents, automations, capabilities, schemas, and skills",
      "- `chats/` — chat metadata (secrets and live sandbox tokens are excluded)",
      "- `activity/` — recent activity & audit log",
      "",
    ].join("\n"),
  });

  entries.push({
    path: "account/profile.json",
    content: json({
      account: payload.viewer,
      profile: payload.profile,
    }),
  });

  if (payload.memory) {
    entries.push({ path: "account/memory.json", content: json(payload.memory) });
  }
  if (payload.memoryMarkdown) {
    entries.push({
      path: "account/memory.md",
      content: payload.memoryMarkdown,
    });
  }

  entries.push({ path: "projects/projects.json", content: json(payload.projects) });
  entries.push({ path: "projects/goals.json", content: json(payload.goals) });
  entries.push({ path: "projects/updates.json", content: json(payload.updates) });
  entries.push({ path: "projects/links.json", content: json(payload.links) });

  const usedNoteNames = new Set<string>();
  for (const note of payload.notes) {
    const base = slugifyFilename(note.title || "untitled");
    let filename = `${base}.md`;
    if (usedNoteNames.has(filename)) {
      filename = `${base}-${note.id.slice(0, 8)}.md`;
    }
    usedNoteNames.add(filename);
    entries.push({
      path: `projects/notes/${filename}`,
      content: `# ${note.title || "Untitled"}\n\n${note.markdown}\n`,
    });
  }

  entries.push({ path: "tasks/areas.json", content: json(payload.areas) });
  entries.push({ path: "tasks/issues.json", content: json(payload.issues) });
  entries.push({ path: "tasks/checklists.json", content: json(payload.taskLists) });
  entries.push({ path: "library/quotes.json", content: json(payload.quotes) });

  for (const wikiFile of payload.wikiFiles) {
    entries.push({
      path: `wiki/${wikiFile.path.replace(/^\/+/, "")}`,
      content: wikiFile.markdown,
    });
  }

  entries.push({ path: "agents/custom-agents.json", content: json(payload.customAgents) });
  entries.push({ path: "agents/automations.json", content: json(payload.automations) });
  entries.push({ path: "agents/capabilities.json", content: json(payload.capabilities) });
  entries.push({ path: "agents/schemas.json", content: json(payload.conceptSchemas) });
  entries.push({ path: "agents/skills.json", content: json(payload.skills) });
  entries.push({ path: "chats/chats.json", content: json(payload.chats) });
  entries.push({ path: "activity/recent-activity.json", content: json(payload.activity) });

  return entries;
}

export async function exportUserAccountZip(
  viewer: Viewer,
  authMode: AuthMode,
): Promise<Uint8Array> {
  const userId = viewer.id;
  const [
    profileRows,
    memoryResult,
    areas,
    issues,
    taskLists,
    projects,
    goals,
    updates,
    links,
    notes,
    quotes,
    wikiFiles,
    chats,
    customAgents,
    automations,
    capabilities,
    schemas,
    skills,
    activity,
  ] = await Promise.all([
    db.select().from(userProfile).where(eq(userProfile.userId, userId)).limit(1),
    loadProfileFacts(authMode, userId),
    db.select().from(area).where(eq(area.userId, userId)),
    db.select().from(issue).where(eq(issue.userId, userId)).orderBy(desc(issue.createdAt)),
    db.select().from(taskList).where(eq(taskList.userId, userId)),
    db.select().from(project).where(eq(project.userId, userId)).orderBy(desc(project.updatedAt)),
    db.select().from(projectGoal).where(eq(projectGoal.userId, userId)),
    db.select().from(projectUpdate).where(eq(projectUpdate.userId, userId)).orderBy(desc(projectUpdate.createdAt)),
    db.select().from(projectLink).where(eq(projectLink.userId, userId)),
    db.select().from(projectNote).where(eq(projectNote.userId, userId)).orderBy(desc(projectNote.updatedAt)),
    db.select().from(libraryQuote).where(eq(libraryQuote.userId, userId)).orderBy(desc(libraryQuote.createdAt)),
    buildWikiExport(userId).catch(() => []),
    db
      .select({
        id: chat.id,
        title: chat.title,
        projectId: chat.projectId,
        goalId: chat.goalId,
        createdAt: chat.createdAt,
        updatedAt: chat.updatedAt,
      })
      .from(chat)
      .where(eq(chat.userId, userId))
      .orderBy(desc(chat.updatedAt)),
    db.select().from(customAgent).where(eq(customAgent.userId, userId)),
    db.select().from(pearlAutomation).where(eq(pearlAutomation.userId, userId)),
    db.select().from(capability).where(eq(capability.userId, userId)),
    db.select().from(conceptSchema).where(eq(conceptSchema.userId, userId)),
    db.select().from(userSkill).where(eq(userSkill.userId, userId)),
    listUserActivity(userId, { limit: 150 }),
  ]);

  const dataKey = await getUserDataKeyIfPresent(userId);
  const rawProfile = profileRows[0] ?? null;
  const decryptedProfile = rawProfile
    ? {
        ...rawProfile,
        healthNotes: decryptNullableUserField(rawProfile.healthNotes, dataKey),
      }
    : null;

  const entries = buildExportArchiveEntries({
    exportedAt: new Date().toISOString(),
    viewer: {
      id: viewer.id,
      name: viewer.name,
      email: viewer.email,
    },
    profile: decryptedProfile,
    memoryMarkdown: formatMemoryDocument(memoryResult),
    memory: memoryResult,
    areas,
    issues,
    taskLists,
    projects,
    goals,
    updates,
    links,
    notes: notes.map((note) => ({
      id: note.id,
      title: note.title,
      markdown: decryptUserField(note.markdown, dataKey),
      projectId: note.projectId,
      updatedAt: note.updatedAt.toISOString(),
    })),
    quotes,
    wikiFiles,
    chats,
    customAgents,
    automations,
    capabilities,
    conceptSchemas: schemas,
    skills,
    activity,
  });

  const zip = new JSZip();
  for (const entry of entries) {
    zip.file(entry.path, entry.content);
  }
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return new Uint8Array(buffer);
}

function slugifyFilename(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "untitled";
}
