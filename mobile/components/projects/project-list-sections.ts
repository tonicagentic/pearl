import type { ProjectDto } from "@/src/projects-client";
import {
  groupProjectsByStatus as groupShared,
  type ProjectListSection as SharedSection,
  type ProjectListSectionId,
} from "@/lib/projects/list-sections";

export type { ProjectListSectionId };

export type ProjectListSection = SharedSection<ProjectDto>;

/** Group projects into In Progress / Backlog / Done (omit empty Done). */
export function groupProjectsByStatus(
  projects: readonly ProjectDto[],
): readonly ProjectListSection[] {
  return groupShared(
    projects.map((p) => ({
      ...p,
      updatedAt:
        typeof p.updatedAt === "string"
          ? p.updatedAt
          : new Date(p.updatedAt).toISOString(),
    })),
  ) as readonly ProjectListSection[];
}
