import type { ProjectLabelDto } from "@/lib/db/project-labels";
import type {
  Project,
  ProjectLabelColor,
  ProjectPriority,
  ProjectStatus,
} from "@/lib/db/schema";

export type SerializedProject = {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly status: ProjectStatus;
  readonly priority: ProjectPriority;
  readonly startDate: string | null;
  readonly targetDate: string | null;
  /** Curated Lucide icon key; null means client falls back to name-hash. */
  readonly iconKey: string | null;
  /** Mark color token; null means client falls back to name-hash color. */
  readonly color: ProjectLabelColor | null;
  /** Shared Vercel Drive for project sandboxes; null until first provision. */
  readonly driveName: string | null;
  readonly labels: readonly ProjectLabelDto[];
  readonly openIssueCount: number;
  readonly resolvedIssueCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export function serializeProject(
  row: Project,
  labels: readonly ProjectLabelDto[] = [],
  issueCounts: {
    readonly openIssueCount?: number;
    readonly resolvedIssueCount?: number;
  } = {},
): SerializedProject {
  return {
    id: row.id,
    name: row.name,
    instructions: row.instructions,
    status: row.status,
    priority: row.priority,
    startDate: row.startDate,
    targetDate: row.targetDate,
    iconKey: row.iconKey ?? null,
    color: row.color ?? null,
    driveName: row.driveName ?? null,
    labels,
    openIssueCount: issueCounts.openIssueCount ?? 0,
    resolvedIssueCount: issueCounts.resolvedIssueCount ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
