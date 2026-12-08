/** Matches `ProjectStatus` in the database schema. Kept local so mobile can share this file without loading the schema. */
type ProjectStatus =
  | "backlog"
  | "planned"
  | "in_progress"
  | "ongoing"
  | "completed"
  | "canceled";

export type ProjectListSectionId = "in_progress" | "backlog" | "done";

export type ProjectListItem = {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
  readonly updatedAt: string;
};

export type ProjectListSection<T extends ProjectListItem = ProjectListItem> = {
  readonly id: ProjectListSectionId;
  readonly label: string;
  readonly projects: readonly T[];
};

const SECTION_ORDER: readonly {
  readonly id: ProjectListSectionId;
  readonly label: string;
  readonly statuses: readonly ProjectStatus[];
}[] = [
  {
    id: "in_progress",
    label: "In Progress",
    statuses: ["in_progress", "ongoing", "planned"],
  },
  {
    id: "backlog",
    label: "Backlog",
    statuses: ["backlog"],
  },
  {
    id: "done",
    label: "Done",
    statuses: ["completed", "canceled"],
  },
];

function sortByUpdatedAt<T extends ProjectListItem>(a: T, b: T): number {
  return b.updatedAt.localeCompare(a.updatedAt);
}

/** Group projects into In Progress / Backlog / Done (omit empty Done). */
export function groupProjectsByStatus<T extends ProjectListItem>(
  projects: readonly T[],
): readonly ProjectListSection<T>[] {
  return SECTION_ORDER.map((section) => ({
    id: section.id,
    label: section.label,
    projects: projects
      .filter((project) => section.statuses.includes(project.status))
      .sort(sortByUpdatedAt),
  })).filter(
    (section) =>
      section.projects.length > 0 ||
      section.id === "in_progress" ||
      section.id === "backlog",
  );
}
