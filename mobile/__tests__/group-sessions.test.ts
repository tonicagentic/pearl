import { groupSessionsForProjects } from "../src/group-sessions";
import type { ChatListItem } from "../src/chats-client";

function session(
  id: string,
  updatedAt: string,
  projectId?: string,
): ChatListItem {
  return {
    id,
    title: id,
    updatedAt,
    projectId: projectId ?? null,
    waitingForInput: false,
    presence: "idle",
    mode: "durable",
  };
}

test("lists ungrouped sessions first and folders only when a session is linked", () => {
  const grouped = groupSessionsForProjects({
    sessions: [
      session("loose-new", "2026-12-02T00:00:00.000Z"),
      session("in-pearl", "2026-12-03T00:00:00.000Z", "pearl"),
      session("loose-old", "2026-12-01T00:00:00.000Z"),
      session("in-other", "2026-11-01T00:00:00.000Z", "other"),
      session("in-pearl-old", "2026-11-02T00:00:00.000Z", "pearl"),
    ],
    projectNames: new Map([
      ["pearl", "Pearl"],
      ["empty", "Empty"],
    ]),
  });

  expect(grouped.loose.map((item) => item.id)).toEqual([
    "loose-new",
    "loose-old",
  ]);
  expect(grouped.folders.map((folder) => folder.name)).toEqual([
    "Pearl",
    "Project",
  ]);
  expect(grouped.folders[0]?.sessions.map((item) => item.id)).toEqual([
    "in-pearl",
    "in-pearl-old",
  ]);
  expect(grouped.folders.some((folder) => folder.id === "empty")).toBe(false);
});
