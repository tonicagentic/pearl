import type { ReactNode } from "react";

import {
  PriorityNoneIcon,
  PrioritySignalIcon,
  PriorityUrgentIcon,
  StatusBacklogIcon,
  StatusCanceledIcon,
  StatusCompletedIcon,
  StatusInProgressIcon,
  StatusOngoingIcon,
  StatusPlannedIcon,
} from "@/components/workspaces/project-property-icons";
import type {
  ProjectPriority,
  ProjectStatus,
} from "@/src/projects-client";

export type ProjectPropertyOption<T extends string> = {
  readonly value: T;
  readonly label: string;
  readonly icon: (props?: { readonly size?: number }) => ReactNode;
};

export const PROJECT_STATUS_OPTIONS: readonly ProjectPropertyOption<ProjectStatus>[] =
  [
    {
      value: "backlog",
      label: "Backlog",
      icon: (props) => <StatusBacklogIcon {...props} />,
    },
    {
      value: "planned",
      label: "Planned",
      icon: (props) => <StatusPlannedIcon {...props} />,
    },
    {
      value: "in_progress",
      label: "In Progress",
      icon: (props) => <StatusInProgressIcon {...props} />,
    },
    {
      value: "ongoing",
      label: "Ongoing",
      icon: (props) => <StatusOngoingIcon {...props} />,
    },
    {
      value: "completed",
      label: "Completed",
      icon: (props) => <StatusCompletedIcon {...props} />,
    },
    {
      value: "canceled",
      label: "Canceled",
      icon: (props) => <StatusCanceledIcon {...props} />,
    },
  ];

export const PROJECT_PRIORITY_OPTIONS: readonly ProjectPropertyOption<ProjectPriority>[] =
  [
    {
      value: "none",
      label: "No priority",
      icon: (props) => <PriorityNoneIcon {...props} />,
    },
    {
      value: "urgent",
      label: "Urgent",
      icon: (props) => <PriorityUrgentIcon {...props} />,
    },
    {
      value: "high",
      label: "High",
      icon: (props) => <PrioritySignalIcon level={3} {...props} />,
    },
    {
      value: "medium",
      label: "Medium",
      icon: (props) => <PrioritySignalIcon level={2} {...props} />,
    },
    {
      value: "low",
      label: "Low",
      icon: (props) => <PrioritySignalIcon level={1} {...props} />,
    },
  ];

export function statusMeta(
  status: ProjectStatus,
): ProjectPropertyOption<ProjectStatus> {
  return (
    PROJECT_STATUS_OPTIONS.find((row) => row.value === status) ??
    PROJECT_STATUS_OPTIONS[0]!
  );
}

export function priorityMeta(
  priority: ProjectPriority,
): ProjectPropertyOption<ProjectPriority> {
  return (
    PROJECT_PRIORITY_OPTIONS.find((row) => row.value === priority) ??
    PROJECT_PRIORITY_OPTIONS[0]!
  );
}

export function statusLabel(status: ProjectStatus): string {
  return statusMeta(status).label;
}

export function priorityLabel(priority: ProjectPriority): string {
  return priorityMeta(priority).label;
}
