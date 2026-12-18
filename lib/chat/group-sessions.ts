export type SessionFolder<T> = {
  readonly id: string;
  readonly name: string;
  readonly sessions: readonly T[];
};

export type GroupedSessions<T> = {
  readonly loose: readonly T[];
  readonly folders: readonly SessionFolder<T>[];
};

/**
 * Ungrouped sessions first, then one folder per project that has a linked
 * session. Folder order follows the newest session in each folder.
 */
export function groupSessionsForProjects<
  T extends { readonly projectId?: string | null; readonly updatedAt: string },
>(input: {
  readonly sessions: readonly T[];
  readonly projectNames: ReadonlyMap<string, string>;
}): GroupedSessions<T> {
  const loose: T[] = [];
  const byProject = new Map<string, T[]>();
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
