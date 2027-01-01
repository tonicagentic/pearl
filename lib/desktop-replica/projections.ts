import { get as getBlob } from "@vercel/blob";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { ClientSessionState } from "eve/client";

import { archiveSpokenTurns, useChatArchiveReads } from "@/lib/chat/archive";
import { attachSessionStarted, projectChatWindow } from "@/lib/chat/hydration-window";
import type { SpokenTurn } from "@/lib/chat/spoken-turns";
import { mergeTranscript, sourceKey } from "@/lib/chat/transcript";
import { ProjectCodeError } from "@/lib/coder/project-code-model";
import { isAgentMarkBrows, isAgentMarkGaze, isAgentMarkShape, isAgentMarkTalk } from "@/lib/custom-agents/mark";
import { listCustomAgents } from "@/lib/custom-agents/store";
import { readChatArchive } from "@/lib/db/chat-archive";
import { db } from "@/lib/db/client";
import { listProjectIssues } from "@/lib/db/issues";
import { desktopLinkedArtifact, listProjectArtifacts } from "@/lib/db/project-artifacts";
import { projectCodeEnvelope } from "@/lib/db/project-code";
import { listProjectGoals } from "@/lib/db/project-goals";
import { listLabelsForProject } from "@/lib/db/project-labels";
import { listProjectLinks } from "@/lib/db/project-links";
import { getNote, listProjectNotes } from "@/lib/db/project-notes";
import { listProjectUpdates } from "@/lib/db/project-updates";
import { getProject, listProjectChats } from "@/lib/db/projects";
import { agentAttachment, chat, chatEvent, customAgent, feedActionCard, pearlAutomation } from "@/lib/db/schema";
import { listProjectPins } from "@/lib/db/workbench-pins";
import { issueState, todayIso } from "@/lib/issues";
import { artifactKindFromBasename } from "@/lib/library/artifact-kind";
import { artifactDisplayName } from "@/lib/library/artifact-upload";
import { catalogArtifact, catalogArtifacts } from "@/lib/library/artifact-catalog";
import { stripProjectFileFrontmatter } from "@/lib/project-files";
import { serializeProject } from "@/lib/projects/serialize";

import { desktopMemoryRecords } from "./memory";
import { archiveSearchText, boundedArchiveEntry, boundedTurns, desktopEventRangeSize, readDesktopArchiveRange,
  readDesktopEventRange } from "./chat-ranges";
import {
  desktopArtifactPrefix, desktopAttachmentUrl, record,
  type DesktopRecord, type Scope,
} from "./source";

const archivePageSize = 64;
const bodyRecordBytes = 1_500_000;
const archivePayloadBytes = 550_000; // Archive also carries search text.
const serializedBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** Project one authenticated account's group. Source errors must not become deletions. */
export async function readDesktopGroup(scope: Scope, kind: string, key: string): Promise<DesktopRecord[]> {
  switch (kind) {
    case "memory": return key === "" ? desktopMemoryRecords(scope) : [];
    case "chat": return key ? readChat(scope.accountId, key) : [];
    case "chat-event-range": return readDesktopEventRange(scope.accountId, key);
    case "chat-archive-range": return readDesktopArchiveRange(scope.accountId, key);
    case "project": return key ? readProject(scope, key) : [];
    case "note": return key ? readNote(scope.accountId, key) : [];
    case "attachment": return key ? readAttachment(scope, key) : [];
    case "artifact": return key ? readArtifact(scope, key) : [];
    default: return [];
  }
}

async function readNote(accountId: string, id: string): Promise<DesktopRecord[]> {
  const note = await getNote(accountId, id);
  if (!note) return [];
  const preview = note.markdown.replace(/^#+\s+/gm, "").replace(/\s+/g, " ").trim().slice(0, 100) || null;
  return [record("note", id, { ...note, preview }, note.title, note.markdown)];
}

async function readProject(scope: Scope, id: string): Promise<DesktopRecord[]> {
  const userId = scope.accountId;
  const owned = await getProject(userId, id);
  if (!owned) return [];
  const [chats, pins, issues, artifacts, goals, notes, links, agents, labels, updates, code] = await Promise.all([
    listProjectChats(userId, id),
    listProjectPins(userId, id),
    listProjectIssues(userId, id),
    listProjectArtifacts(userId, id),
    listProjectGoals(userId, id),
    listProjectNotes(userId, id),
    listProjectLinks(userId, id),
    listCustomAgents(userId, { projectId: id }),
    listLabelsForProject(userId, id),
    listProjectUpdates(userId, id),
    projectCodeEnvelope(userId, id).catch((error: unknown) => {
      if (error instanceof ProjectCodeError && error.status === 404) return null;
      throw error;
    }),
  ]);
  if (!code) return [];

  const project = serializeProject(owned, labels, {
    openIssueCount: issues.filter(row => row.status === "open").length,
    resolvedIssueCount: issues.filter(row => row.status === "resolved").length,
  });
  const today = todayIso();
  const workspace = {
    project, plans: [], agents,
    chats: chats.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
    pins: pins.map(pin => ({
      id: pin.id, userId: pin.userId, owner: pin.owner, name: pin.name, fullName: pin.fullName,
      vercelProjectId: pin.vercelProjectId ?? null, vercelTeamId: pin.vercelTeamId ?? null,
      expoProjectId: pin.expoProjectId ?? null, expoUpdateChannel: pin.expoUpdateChannel ?? null,
      createdAt: pin.createdAt, updatedAt: pin.updatedAt,
    })),
    issues: issues.map(row => ({
      id: row.id, title: row.title, description: row.description, status: row.status,
      dueDate: row.dueDate, reviewDate: row.reviewDate, createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(), resolvedAt: row.resolvedAt?.toISOString() ?? null,
      areaId: row.areaId, areaName: row.areaName, projectId: row.projectId, goalId: row.goalId,
      state: issueState(row), dueSoon: row.status === "open" && row.dueDate !== null && row.dueDate <= today,
    })),
    artifacts, goals, notes, links, updates,
  };
  const result = [
    record("project", id, project, project.name, project.instructions),
    record("project-workspace", id, workspace, project.name,
      JSON.stringify({ issues: workspace.issues, goals, links, updates })),
    record("project-code", id, code),
  ];
  // No legacy plan migration: a body read must not create links or write Blobs.
  const markdown = artifacts.filter(artifact => /\.(md|markdown)$/i.test(artifact.pathname)
    && desktopArtifactPrefix(scope, artifact.pathname));
  const catalog = await catalogArtifacts(userId, markdown.map(artifact => artifact.pathname));
  for (const artifact of markdown) {
    const key = `${id}:${artifact.id}`;
    const unavailable = (availability: "missingSource" | "onlineOnly") => record("project-file", key, {
      artifact, path: artifact.pathname, title: artifact.title, projectId: id,
    }, artifact.title, undefined, undefined, availability);
    const metadata = catalog.get(artifact.pathname);
    if (!metadata?.objectPath || metadata.size === null || metadata.size > bodyRecordBytes || metadata.state !== "available") {
      result.push(unavailable(metadata?.state === "onlineOnly" || (metadata?.size ?? 0) > bodyRecordBytes
        ? "onlineOnly" : "missingSource"));
      continue;
    }
    const blob = await getBlob(metadata.objectPath, { access: "private", useCache: false });
    if (blob?.statusCode !== 200 || blob.blob.etag !== metadata.etag || blob.blob.size !== metadata.size) {
      if (blob?.statusCode === 200) await blob.stream.cancel();
      throw new Error("Desktop project file content did not match the catalog.");
    }
    const parsed = stripProjectFileFrontmatter(await new Response(blob.stream).text());
    const path = `/workspace/${artifact.pathname.slice(desktopArtifactPrefix(scope, artifact.pathname)!.length)}`;
    const title = parsed.title ?? artifact.title;
    const slug = parsed.slug ?? (artifact.pathname.split("/").pop()?.replace(/\.md$/i, "") || "file");
    const preview = record("project-file", key, {
      artifact, content: parsed.markdown, path, title, slug, projectId: id,
    }, title, parsed.markdown);
    result.push(serializedBytes(preview) <= bodyRecordBytes ? preview : unavailable("onlineOnly"));
  }
  return result;
}

async function readArtifact(scope: Scope, pathname: string): Promise<DesktopRecord[]> {
  const prefix = desktopArtifactPrefix(scope, pathname);
  if (!prefix) return [];
  const basename = artifactDisplayName(pathname.slice(prefix.length));
  const kind = artifactKindFromBasename(basename);
  const metadata = await catalogArtifact(scope.accountId, pathname);
  if (metadata?.state === "deleted") return [];
  if (!metadata) {
    const link = await desktopLinkedArtifact(scope.accountId, pathname);
    return link ? [record("file", pathname, {
      pathname, basename, name: basename, uploadedAt: link.createdAt, kind,
    }, basename, undefined, undefined, "missingSource")] : [];
  }
  const digest = metadata.state === "available" ? metadata.digest : null;
  return [record("file", pathname, {
    pathname, basename, name: basename, size: metadata.size ?? undefined, uploadedAt: metadata.uploadedAt,
    kind,
  }, basename, undefined, digest && metadata.size !== null
    ? [{ id: `file:${pathname}`, revision: digest, digest, size: metadata.size }] : undefined,
  metadata.state === "available" ? undefined : metadata.state)];
}

async function readAttachment(scope: Scope, id: string): Promise<DesktopRecord[]> {
  const [row] = await db.select({
    id: agentAttachment.id, name: agentAttachment.name, mediaType: agentAttachment.mediaType,
    size: agentAttachment.byteLength, createdAt: agentAttachment.createdAt,
    state: agentAttachment.desktopBlobState, digest: agentAttachment.desktopBlobDigest,
    stored: agentAttachment.blobUrl,
  }).from(agentAttachment)
    .where(and(eq(agentAttachment.id, id), eq(agentAttachment.userId, scope.accountId))).limit(1);
  if (!row) return [];

  const { state, digest, stored, ...item } = row;
  const available = state === "available" && Boolean(desktopAttachmentUrl(scope, stored)) && digest;
  return [record("attachment", id, item, item.name, undefined,
    available ? [{ id: `attachment:${id}`, revision: digest, digest, size: item.size }] : undefined,
    available ? undefined : state === "onlineOnly" ? "onlineOnly" : "missingSource")];
}

type OfflineSession = ClientSessionState & { _archiveStart?: number };

async function readChat(userId: string, chatId: string): Promise<DesktopRecord[]> {
  const owned = and(eq(chat.id, chatId), eq(chat.userId, userId), eq(chat.automationHidden, false));
  const [row] = await db.select({
    id: chat.id, title: chat.title, updatedAt: chat.updatedAt, lastReadAt: chat.lastReadAt,
    kind: chat.kind, eveOnly: chat.eveOnly, projectId: chat.projectId, goalId: chat.goalId,
    remoteAgentId: chat.remoteAgentId, builtinSpecialistKey: chat.builtinSpecialistKey, workMode: chat.workMode,
    pendingMessage: chat.pendingUserMessage, pendingAt: chat.pendingUserMessageCreatedAt,
    spokenTurns: chat.spokenTurns, quickTurns: chat.quickTurns, agentId: chat.customAgentId,
    lastEventIndex: sql<number | null>`(select e.event_index from chat_event e
      where e.chat_id = ${chat.id} and e.event_index >= 0 order by e.event_index desc limit 1)`,
    // Fetch only the cursor fields. No stored `inbox` (or future writer fields)
    // enter the projection, even temporarily.
    session: sql<OfflineSession | null>`case when ${chat.eveSession}->>'sessionId' is not null then
      jsonb_strip_nulls(jsonb_build_object('sessionId', ${chat.eveSession}->'sessionId',
        'streamIndex', ${chat.eveSession}->'streamIndex', '_archiveStart', ${chat.eveSession}->'_archiveStart')) end`,
    agent: {
      id: customAgent.id, name: customAgent.name, accent: customAgent.accent,
      markShape: customAgent.markShape, markTalk: customAgent.markTalk, markBrows: customAgent.markBrows,
      markGaze: customAgent.markGaze, instructions: customAgent.instructions,
    },
    isAutomation: sql<boolean>`exists (select 1 from ${pearlAutomation} a
        where a.user_id = ${userId} and a.last_chat_id = ${chat.id})
      or exists (select 1 from ${feedActionCard} f
        where f.user_id = ${userId} and f.chat_id = ${chat.id} and f.source = 'automation')`,
  }).from(chat)
    .leftJoin(customAgent, and(eq(customAgent.id, chat.customAgentId), eq(customAgent.userId, userId)))
    .where(owned).limit(1);
  if (!row) return [];

  const preferArchive = useChatArchiveReads();
  const nextEventIndex = (row.lastEventIndex ?? -1) + 1;
  const tailStart = Math.floor((row.lastEventIndex ?? 0) / desktopEventRangeSize) * desktopEventRangeSize;
  const fields = { event: chatEvent.event, eventIndex: chatEvent.eventIndex, createdAt: chatEvent.createdAt };
  const [recent, archive, settlement, markers] = await Promise.all([
    db.select(fields).from(chatEvent).innerJoin(chat, eq(chat.id, chatEvent.chatId))
      .where(and(owned, gte(chatEvent.eventIndex, tailStart),
        lt(chatEvent.eventIndex, sql`${nextEventIndex}::bigint`))).orderBy(chatEvent.eventIndex),
    preferArchive ? readChatArchive(userId, chatId, undefined, archivePageSize) : null,
    row.pendingAt ? db.execute(sql`
      select 1 from chat_event e join chat c on c.id = e.chat_id
      where c.id = ${chatId} and c.user_id = ${userId} and not c.automation_hidden
        and e.event_index >= 0 and e.created_at >= ${row.pendingAt.toISOString()}::timestamp
        and e.event->>'type' in ('turn.paused', 'turn.settled', 'session.ended')
      limit 1
    `) : null,
    row.session && tailStart > 0 ? db.select(fields)
      .from(chatEvent).innerJoin(chat, eq(chat.id, chatEvent.chatId))
      .where(and(owned, gte(chatEvent.eventIndex, 0), lt(chatEvent.eventIndex, tailStart),
        sql`${chatEvent.event}->>'type' = 'session.started'`))
      .orderBy(desc(chatEvent.eventIndex)).limit(1) : [],
  ]);
  const archiveSettlement = preferArchive && row.pendingAt && row.session ? await db.execute(sql`
      select 1 from chat_archive_fact t join chat c on c.id = t.chat_id
      where c.id = ${chatId} and c.user_id = ${userId} and not c.automation_hidden
        and t.session_id = ${row.session.sessionId} and t.fact->>'kind' = 'turn'
        and t.occurred_at >= ${row.pendingAt.toISOString()}::timestamptz
        and exists (select 1 from chat_archive_fact m where m.chat_id = t.chat_id
          and m.session_id = t.session_id and m.turn_id = t.turn_id and m.occurred_at <= t.occurred_at
          and m.occurred_at >= ${row.pendingAt.toISOString()}::timestamptz
          and m.fact @> '{"kind":"message","role":"user"}'::jsonb)
      limit 1
    `) : null;
  const marker = recent.some(({ event }) => event.type === "session.started") ? null : markers[0] ?? null;
  const attached = attachSessionStarted(recent, marker, tailStart > 0);
  // The saved display cursor identifies a fixed range even if imported rows
  // have index gaps. Online hydration still uses its own turn-aligned window.
  const hydratedFromIndex = tailStart;
  const hydrated = projectChatWindow(attached.rows, row.session);
  const visibleIds = new Set(hydrated.events.flatMap(event =>
    event.type === "delivery.consumed" ? event.data.history?.map(turn => turn.id) ?? [] : []));

  const identity = { chatId, projectId: row.projectId };
  const headEntries = [];
  let archiveBefore = archive?.nextBefore ?? null;
  let bytes = 0;
  let archiveTruncated = false;
  for (const original of [...(archive?.entries ?? [])].reverse()) {
    const entry = boundedArchiveEntry(original);
    archiveTruncated ||= entry !== original;
    bytes += serializedBytes(entry);
    if (bytes > archivePayloadBytes) {
      archiveBefore = headEntries.at(-1)?.sequence ?? archiveBefore;
      break;
    }
    headEntries.push(entry);
  }
  headEntries.reverse();

  const replayIds = { ...hydrated.replayIds };
  const paintedIds = new Set<string>();
  const liveKeys = new Set(hydrated.events.flatMap(event => sourceKey(event) ?? []));
  const times = new Map<string, number>();
  const savedTurns = preferArchive ? headEntries.flatMap(entry => {
    if (/^(spoken|quick):/.test(entry.id)) return [];
    const turns = archiveSpokenTurns([entry]);
    for (const turn of turns) times.set(turn.id, new Date(entry.occurredAt).getTime());
    if (entry.sessionId === row.session?.sessionId && entry.line !== null && entry.slot !== null && turns.length) {
      const type = entry.fact.kind === "message"
        ? entry.fact.role === "user" ? "delivery.consumed" : "content.completed" : undefined;
      if (type) {
        const key = `${entry.line}:${entry.slot}:${type}`;
        replayIds[key] = turns[0]!.id;
        if (liveKeys.has(key)) paintedIds.add(turns[0]!.id);
      }
    }
    return turns;
  }) : [];
  for (const { event, eventIndex, createdAt } of recent) {
    const at = new Date(event.meta?.at ?? createdAt).getTime();
    const ids = [`event:${eventIndex}`];
    if (event.type === "delivery.consumed") for (const turn of event.data.history ?? []) {
      if (turn.id) ids.push(turn.id);
    }
    for (const id of ids) if (!times.has(id)) times.set(id, at);
  }
  function mergeSaved(safe: readonly SpokenTurn[], fallback: readonly SpokenTurn[]) {
    if (!safe.length) return fallback;
    const byId = new Map(safe.map(turn => [turn.id, turn]));
    return mergeTranscript(fallback.map(turn => byId.get(turn.id) ?? turn), safe)
      .sort((a, b) => (times.get(a.id) ?? 0) - (times.get(b.id) ?? 0));
  }

  const settled = Boolean(archiveSettlement?.rows.length || settlement?.rows.length);
  const pendingUserMessage = settled ? null : row.pendingMessage;
  const historyVisible = row.agentId === null && row.builtinSpecialistKey === null;
  const preview = historyVisible
    ? chatPreview(savedTurns, recent) ?? (tailStart ? await earlierChatPreview(userId, chatId, tailStart) : null)
      ?? (row.pendingMessage ? cleanChatPreview(row.pendingMessage) || null : null)
    : undefined;
  const lastReadAt = row.lastReadAt.toISOString();
  const agent = row.agent;
  const customAgentRef = agent ? {
    id: agent.id, name: agent.name, accent: agent.accent, instructions: agent.instructions,
    markShape: isAgentMarkShape(agent.markShape) ? agent.markShape : "oval",
    markTalk: isAgentMarkTalk(agent.markTalk) ? agent.markTalk : "hinge",
    markBrows: isAgentMarkBrows(agent.markBrows) ? agent.markBrows : "none",
    markGaze: isAgentMarkGaze(agent.markGaze) ? agent.markGaze : "wander",
  } : null;
  const base = {
    id: row.id, title: row.title, projectId: row.projectId, remoteAgentId: row.remoteAgentId,
    builtinSpecialistKey: row.builtinSpecialistKey,
  };
  const summary = {
    ...base, updatedAt: row.updatedAt.toISOString(), historyVisible, presence: "idle", waitingForInput: false,
    ...(historyVisible ? { lastReadAt, workMode: row.workMode, mode: "quick",
      isAutomation: row.isAutomation, lastMessagePreview: preview } : {}),
  };
  const detail = {
    ...base, kind: row.kind, eveOnly: row.eveOnly, goalId: row.goalId, lastReadAt, customAgent: customAgentRef,
    workMode: row.workMode, pendingUserMessage, nextEventIndex, hydratedFromIndex,
    hasOlder: hydratedFromIndex > 0 && attached.hasOlder,
    ...(row.session ? { session: { sessionId: row.session.sessionId, streamIndex: hydrated.streamIndex } } : {}),
    events: hydrated.events, eventIndices: hydrated.eventIndices, replayIds, replayThrough: hydrated.replayThrough,
    transcript: mergeSaved(savedTurns, hydrated.transcript),
    archive: mergeSaved(savedTurns.filter(turn => !paintedIds.has(turn.id)), hydrated.archive)
      .filter(turn => !visibleIds.has(turn.id)),
    spokenTurns: row.spokenTurns.filter(turn => !visibleIds.has(turn.id)),
    quickTurns: row.quickTurns.filter(turn => !visibleIds.has(turn.id)),
    ...(preferArchive ? { archiveBefore } : {}),
  };
  const search = hydrated.transcript.map(turn => turn.text).join("\n");
  let detailRecord = record("chat-detail", chatId, detail, row.title, search);
  if (serializedBytes(detailRecord) > bodyRecordBytes) {
    // Mac already renders archive rows without a live fold. For a very large
    // window keep display text, not partial stream lines or raw tool payloads.
    const transcript = boundedTurns(detail.transcript);
    const { session: _session, ...displayOnly } = detail;
    detailRecord = record("chat-detail", chatId, {
      ...displayOnly, events: [], eventIndices: [], replayIds: {}, replayThrough: 0,
      pendingUserMessage: pendingUserMessage?.slice(0, 20_000) ?? null,
      transcript, archive: transcript.filter(turn => !visibleIds.has(turn.id)),
      spokenTurns: boundedTurns(detail.spokenTurns), quickTurns: boundedTurns(detail.quickTurns),
    }, row.title, transcript.map(turn => turn.text).join("\n"), undefined, "onlineOnly");
  }
  return [
    record("chat", chatId, summary, row.title, preview ?? undefined),
    detailRecord,
    ...(archive ? [record("chat-archive", `${chatId}:head`, {
      entries: headEntries, nextBefore: archiveBefore, ...identity,
    }, row.title, archiveSearchText(headEntries), undefined, archiveTruncated ? "onlineOnly" : undefined)] : []),
  ];
}

function cleanChatPreview(raw: string) {
  const value = raw.replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`#>~]+/g, "").replace(/\s+/g, " ").trim();
  return value.length > 140 ? `${value.slice(0, 139).trimEnd()}…` : value;
}

async function earlierChatPreview(userId: string, chatId: string, before: number) {
  // The head may contain no visible text immediately after crossing a range
  // boundary. Recover the prior preview from an indexed, compact text probe.
  const { rows } = await db.execute<{ preview: string | null }>(sql`
    SELECT left(CASE e.event->>'type'
      WHEN 'content.completed' THEN CASE WHEN coalesce(e.event#>>'{data,kind}', 'text') = 'text'
        THEN coalesce(e.event#>>'{data,value}', e.event#>>'{data,fallbackText}') END
      WHEN 'delivery.consumed' THEN (
        SELECT string_agg(left(p.value->>'text', 4096), ' ' ORDER BY p.n)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.event#>'{data,parts}') = 'array'
          THEN e.event#>'{data,parts}' ELSE '[]'::jsonb END) WITH ORDINALITY AS p(value,n)
        WHERE coalesce(p.value->>'kind', p.value->>'type') = 'text'
      )
      WHEN 'interaction.opened' THEN coalesce(e.event#>>'{data,request,prompt}', e.event#>>'{data,request,title}')
    END, 4096) AS preview
    FROM chat_event e JOIN chat c ON c.id = e.chat_id
    WHERE c.id = ${chatId} AND c.user_id = ${userId} AND NOT c.automation_hidden
      AND e.event_index >= 0 AND e.event_index < ${before}
      AND e.event->>'type' IN ('content.completed', 'delivery.consumed', 'interaction.opened')
    ORDER BY e.event_index DESC LIMIT 8
  `);
  return rows.map(({ preview }) => cleanChatPreview(preview ?? "")).find(Boolean) ?? null;
}

function chatPreview(
  savedTurns: readonly SpokenTurn[], events: Parameters<typeof projectChatWindow>[0],
): string | null {
  for (const turn of [...savedTurns].reverse()) {
    const preview = cleanChatPreview(turn.text);
    if (preview) return preview;
  }
  let candidates = 0;
  for (let i = events.length - 1; i >= 0 && candidates < 8; i--) {
    const { event } = events[i]!;
    let value: unknown;
    if (event.type === "content.completed") {
      const data = event.data as { kind?: string; value?: unknown; fallbackText?: string };
      value = !data.kind || data.kind === "text" ? data.value ?? data.fallbackText : undefined;
    } else if (event.type === "delivery.consumed") {
      const parts = event.data.parts as readonly { kind?: string; type?: string; text?: string }[] | undefined;
      value = parts?.flatMap(part => (part.kind ?? part.type) === "text" ? [part.text] : []).join(" ");
    } else if (event.type === "interaction.opened") {
      value = event.data.request?.prompt ?? event.data.request?.title;
    } else continue;
    candidates++;
    const preview = typeof value === "string" ? cleanChatPreview(value) : "";
    if (preview) return preview;
  }
  return null;
}
