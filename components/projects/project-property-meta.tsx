import type { ProjectPriority, ProjectStatus } from "@/lib/db/schema";

export type ProjectPropertyOption<T extends string> = {
  readonly value: T;
  readonly label: string;
};

export const PROJECT_STATUS_OPTIONS: readonly ProjectPropertyOption<ProjectStatus>[] =
  [
    { value: "backlog", label: "Backlog" },
    { value: "planned", label: "Planned" },
    { value: "in_progress", label: "In Progress" },
    { value: "ongoing", label: "Ongoing" },
    { value: "completed", label: "Completed" },
    { value: "canceled", label: "Canceled" },
  ];

export const PROJECT_PRIORITY_OPTIONS: readonly ProjectPropertyOption<ProjectPriority>[] =
  [
    { value: "none", label: "No priority" },
    { value: "urgent", label: "Urgent" },
    { value: "high", label: "High" },
    { value: "medium", label: "Medium" },
    { value: "low", label: "Low" },
  ];

export function statusLabel(status: ProjectStatus): string {
  return (
    PROJECT_STATUS_OPTIONS.find((row) => row.value === status)?.label ??
    "Backlog"
  );
}

export function priorityLabel(priority: ProjectPriority): string {
  return (
    PROJECT_PRIORITY_OPTIONS.find((row) => row.value === priority)?.label ??
    "No priority"
  );
}

export function statusDotClass(status: ProjectStatus): string {
  switch (status) {
    case "in_progress":
      return "bg-yellow-500";
    case "ongoing":
      return "bg-blue-500";
    case "planned":
      return "bg-muted-foreground/50";
    case "completed":
      return "bg-violet-500";
    case "canceled":
      return "bg-muted-foreground/40";
    default:
      return "bg-orange-500";
  }
}
