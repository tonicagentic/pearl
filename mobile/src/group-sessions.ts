import type { ChatListItem } from "@/src/chats-client";

export type SessionFolder = {
  readonly id: string;
  readonly name: string;
  readonly sessions: readonly ChatListItem[];
};

export type GroupedSessions = {
  readonly loose: readonly ChatListItem[];
  readonly folders: readonly SessionFolder[];
};

/**
 * Ungrouped sessions first, then one folder per project that has a linked
 * session. Folder order follows the newest session in each folder.
 */
export function groupSessionsForProjects(input: {
  readonly sessions: readonly ChatListItem[];
  readonly projectNames: ReadonlyMap<string, string>;
}): GroupedSessions {
  const loose: ChatListItem[] = [];
  const byProject = new Map<string, ChatListItem[]>();
  for (const session of input.sessions) {
    const projectId = session.projectId ?? null;
    if (!projectId) {
      loose.push(session);
      continue;
    }
    const list = byProject.get(projectId);
    if (list) list.push(session);
    else byProject.set(projectId, [session]);
  }

  const folders = [...byProject.entries()].map(([id, sessions]) => ({
    id,
    name: input.projectNames.get(id) ?? "Project",
    sessions,
  }));
  folders.sort((a, b) => {
    const aTime = Date.parse(a.sessions[0]?.updatedAt ?? "") || 0;
    const bTime = Date.parse(b.sessions[0]?.updatedAt ?? "") || 0;
    return bTime - aTime;
  });
  return { loose, folders };
}
