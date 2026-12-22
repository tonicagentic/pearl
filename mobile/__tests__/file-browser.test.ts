import { browserEntries, folderPath, visibleEntries } from "@/components/library/file-browser";

const folders = [
  { id: "p", name: "Plans", parentId: null },
  { id: "s", name: "Summer", parentId: "p" },
  { id: "e", name: "Empty", parentId: null },
];
const entries = browserEntries(folders, (kind, id) => {
  if (kind === "note") return "p";
  return id === "photos/pool.png" ? "s" : null;
}, [{
  id: "note", title: "Packing", preview: "Pool towels", updatedAt: "2026-04-27",
  goalId: "g", projectId: "trip", projectName: "Trip",
}], {
  artifacts: [
    { pathname: "photos/pool.png", basename: "Pool.png", size: 40, uploadedAt: "2026-04-28", kind: "image" },
    { pathname: "10", basename: "Map 10.pdf", size: 80, uploadedAt: "2026-04-20", kind: "file" },
    { pathname: "2", basename: "Map 2.pdf", size: 90, uploadedAt: "2026-03-10", kind: "file" },
  ],
  projectLinks: [{ pathname: "photos/pool.png", projectId: "trip", projectName: "Trip", title: "Pool" }],
});
const root = { folderId: null, query: "", filter: "all", scope: "all", sort: "name" } as const;

test("browse direct children, folders first, with counts independent of filters", () => {
  const { rows } = visibleEntries(entries, root);
  expect(rows.map((row) => row.id)).toEqual(["e", "p", "2", "10"]);
  expect(rows[0]).toMatchObject({ count: 0 });
  expect(rows[1]).toMatchObject({ count: 2 });
  expect(visibleEntries(entries, { ...root, folderId: "p" }).rows.map((row) => row.id))
    .toEqual(["s", "note"]);
  expect(visibleEntries(entries, { ...root, sort: "date" }).rows.map((row) => row.id))
    .toEqual(["e", "p", "10", "2"]);
});

test("search includes nested items and distinguishes their containing paths", () => {
  const { rows, acrossFolders } = visibleEntries(entries, { ...root, folderId: "e", query: "  POOL  " });
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  expect(acrossFolders).toBe(true);
  expect(rows.map((row) => folderPath(byId, row.parentId))).toEqual(["Files / Plans", "Files / Plans / Summer"]);
  expect(folderPath(byId, null)).toBe("Files");
});

test("type links include filed artifacts; scope filters preserve goal and project semantics", () => {
  expect(visibleEntries(entries, { ...root, filter: "images" }).rows.map((row) => row.id)).toEqual(["photos/pool.png"]);
  expect(visibleEntries(entries, { ...root, filter: "files", initialItem: "10" }).rows[0].id).toBe("10");
  expect(visibleEntries(entries, { ...root, scope: { goalId: "g" }, goalProjectId: "trip" })
    .rows.map((row) => row.id)).toEqual(["note", "photos/pool.png"]);
  expect(visibleEntries(entries, { ...root, scope: { projectId: "trip" }, filter: "notes" })
    .rows.map((row) => row.id)).toEqual(["note"]);
  expect(visibleEntries(entries, { ...root, scope: "unlinked" }).rows.map((row) => row.id)).toEqual(["2", "10"]);
});
