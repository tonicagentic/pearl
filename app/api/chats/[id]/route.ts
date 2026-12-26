import { NextResponse } from "next/server";
import { setChatRemoteAgent } from "@/lib/connected-agents/store";
import {
  deleteChatForUser,
  getChatForUser,
  getChatHistoryPageForUser,
  updateChatTitleForUser,
  updateChatWorkModeForUser,
} from "@/lib/db/queries";
import { setChatBusiness, setChatGoal, setChatProject } from "@/lib/db/projects";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { isWorkMode } from "@/lib/work-mode";
import { useChatArchiveReads } from "@/lib/chat/archive";
import { readChatArchive } from "@/lib/db/chat-archive";

export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const setupStatus = await getSetupStatus();

  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ chat: null }, { status: 503 });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer) {
    return NextResponse.json({ chat: null }, { status: 401 });
  }

  const { id } = await params;
  const search = new URL(request.url).searchParams;
  const archiveBefore = search.get("archiveBefore");
  if (search.get("history") === "archive" || archiveBefore !== null) {
    if (!useChatArchiveReads()) return NextResponse.json({ error: "Archive unavailable." }, { status: 404 });
    const cursor = archiveBefore == null ? undefined : Number(archiveBefore);
    if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor <= 0)) {
      return NextResponse.json({ error: "Invalid archive cursor." }, { status: 400 });
    }
    const archive = await readChatArchive(viewer.id, id, cursor);
    if (!archive.entries.length && !await getChatForUser(id, viewer.id)) {
      return NextResponse.json({ archive: null }, { status: 404 });
    }
    return NextResponse.json({ archive });
  }
  const beforeIndex = search.get("beforeIndex");
  if (beforeIndex != null) {
    const cursor = Number(beforeIndex);
    if (!Number.isSafeInteger(cursor) || cursor < 0) {
      return NextResponse.json({ error: "Invalid beforeIndex." }, { status: 400 });
    }
    const history = await getChatHistoryPageForUser(id, viewer.id, cursor);
    if (!history) {
      return NextResponse.json({ history: null }, { status: 404 });
    }
    return NextResponse.json({ history });
  }

  const chat = await getChatForUser(id, viewer.id);

  if (!chat) {
    return NextResponse.json({ chat: null }, { status: 404 });
  }

  return NextResponse.json({ chat });
}

/** Change an owned chat's metadata without refiling its specialist origin. */
export async function PATCH(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const setupStatus = await getSetupStatus();

  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ error: "Unavailable." }, { status: 503 });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await params;
  const body = ((await request.json().catch(() => null)) ?? {}) as {
    readonly projectId?: string | null;
    readonly businessEntityId?: string | null;
    readonly goalId?: string | null;
    readonly remoteAgentId?: string | null;
    readonly title?: string;
    readonly workMode?: unknown;
  };

  const hasProject = body.projectId !== undefined;
  const hasBusiness = body.businessEntityId !== undefined;
  const hasGoal = body.goalId !== undefined;
  const hasRemoteAgent = body.remoteAgentId !== undefined;
  const hasTitle = typeof body.title === "string";
  const hasOtherChanges = hasProject || hasBusiness || hasGoal || hasRemoteAgent || hasTitle;
  const { workMode } = body;
  if (workMode !== undefined && !isWorkMode(workMode)) {
    return NextResponse.json({ error: "Invalid work mode." }, { status: 400 });
  }

  if (!hasOtherChanges && workMode === undefined) {
    return NextResponse.json(
      { error: "Provide title, projectId, goalId, remoteAgentId, or workMode." },
      { status: 400 },
    );
  }

  // The work-mode update checks ownership itself; avoid hydrating the entire
  // transcript for a picker change.
  if (hasOtherChanges && !(await getChatForUser(id, viewer.id))) {
    return NextResponse.json({ error: "Chat not found." }, { status: 404 });
  }

  let title: string | undefined;
  let updatedAt: string | undefined;
  let projectId: string | null | undefined;
  let businessEntityId: string | null | undefined;
  let goalId: string | null | undefined;
  let remoteAgentId: string | null | undefined;

  if (hasTitle) {
    try {
      const renamed = await updateChatTitleForUser(id, viewer.id, body.title!);
      if (!renamed) {
        return NextResponse.json({ error: "Chat not found." }, { status: 404 });
      }
      title = renamed.title;
      updatedAt = renamed.updatedAt;
    } catch (cause) {
      return NextResponse.json(
        {
          error:
            cause instanceof Error ? cause.message : "Could not rename chat.",
        },
        { status: 400 },
      );
    }
  }

  if (hasProject) {
    const ok = await setChatProject(viewer.id, id, body.projectId!);
    if (!ok) {
      return NextResponse.json(
        { error: "Could not attach chat to project." },
        { status: 400 },
      );
    }
    projectId = body.projectId!;
  }

  if (hasBusiness) {
    const ok = await setChatBusiness(viewer.id, id, body.businessEntityId!);
    if (!ok) {
      return NextResponse.json(
        { error: "Could not attach chat to business hub." },
        { status: 400 },
      );
    }
    businessEntityId = body.businessEntityId!;
  }

  if (hasGoal) {
    const ok = await setChatGoal(viewer.id, id, body.goalId!, {
      ...(hasProject ? { projectId: body.projectId! } : {}),
    });
    if (!ok) {
      return NextResponse.json(
        { error: "Could not attach chat to goal." },
        { status: 400 },
      );
    }
    goalId = body.goalId!;
  }

  if (hasRemoteAgent) {
    const next =
      typeof body.remoteAgentId === "string" && body.remoteAgentId.trim()
        ? body.remoteAgentId.trim()
        : null;
    const ok = await setChatRemoteAgent(viewer.id, id, next);
    if (!ok) {
      return NextResponse.json(
        { error: "Could not set the connected agent for this chat." },
        { status: 400 },
      );
    }
    remoteAgentId = next;
  }

  if (workMode !== undefined) {
    const updated = await updateChatWorkModeForUser(id, viewer.id, workMode);
    if (!updated) {
      return NextResponse.json({ error: "Chat not found." }, { status: 404 });
    }
  }

  return NextResponse.json({
    ok: true,
    ...(workMode !== undefined ? { workMode } : {}),
    ...(title !== undefined ? { title, updatedAt } : {}),
    ...(projectId !== undefined ? { projectId } : {}),
    ...(businessEntityId !== undefined ? { businessEntityId } : {}),
    ...(goalId !== undefined ? { goalId } : {}),
    ...(remoteAgentId !== undefined ? { remoteAgentId } : {}),
  });
}

export async function DELETE(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
) {
  const setupStatus = await getSetupStatus();

  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const { id } = await params;
  const chat = await getChatForUser(id, viewer.id);

  if (!chat) {
    return NextResponse.json({ ok: false }, { status: 404 });
  }

  await deleteChatForUser(id, viewer.id, {
    requestHeaders: request.headers,
  });

  return NextResponse.json({ ok: true });
}
