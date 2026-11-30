import type { ProjectDto, ProjectStatus } from "@/src/projects-client";

export type ProjectListSectionId = "in_progress" | "backlog" | "done";

export type ProjectListSection = {
  readonly id: ProjectListSectionId;
  readonly label: string;
  readonly projects: readonly ProjectDto[];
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

function sortByUpdatedAt(a: ProjectDto, b: ProjectDto): number {
  return b.updatedAt.localeCompare(a.updatedAt);
}

/** Group projects into In Progress / Backlog / Done (omit empty Done). */
export function groupProjectsByStatus(
  projects: readonly ProjectDto[],
): readonly ProjectListSection[] {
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
