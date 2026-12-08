import { issueState } from "@/lib/issues";

export const TASK_SMART_BUCKETS = [
  "inbox",
  "today",
  "upcoming",
  "anytime",
  "someday",
  "logbook",
] as const;

export type TaskSmartBucket = (typeof TASK_SMART_BUCKETS)[number];

export type TaskSmartListMeta = {
  readonly id: TaskSmartBucket;
  readonly label: string;
  readonly icon: "inbox" | "today" | "upcoming" | "anytime" | "someday" | "logbook";
};

/** Minimal issue shape for smart-list bucketing (web + mobile). */
export type SmartListIssue = {
  readonly id: string;
  readonly title: string;
  /** Optional — hub lists omit bodies to keep the payload slim. */
  readonly description?: string | null;
  readonly status: "open" | "resolved";
  readonly dueDate: string | null;
  readonly reviewDate: string | null;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly areaName: string;
};

const TASK_SMART_LIST_META_LABELS: Record<TaskSmartBucket, string> = {
  inbox: "Inbox",
  today: "Today",
  upcoming: "Upcoming",
  anytime: "Anytime",
  someday: "Someday",
  logbook: "Logbook",
};

const TASK_SMART_LIST_META_ICONS: Record<
  TaskSmartBucket,
  TaskSmartListMeta["icon"]
> = {
  inbox: "inbox",
  today: "today",
  upcoming: "upcoming",
  anytime: "anytime",
  someday: "someday",
  logbook: "logbook",
};

export const TASK_SMART_LIST_META: readonly TaskSmartListMeta[] =
  TASK_SMART_BUCKETS.map((id) => ({
    id,
    label: TASK_SMART_LIST_META_LABELS[id],
    icon: TASK_SMART_LIST_META_ICONS[id],
  }));

export function isTaskSmartBucket(value: string): value is TaskSmartBucket {
  return (TASK_SMART_BUCKETS as readonly string[]).includes(value);
}

/** Today as YYYY-MM-DD in local calendar time. */
export function localTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function somedayReviewDateIso(now: Date = new Date()): string {
  const date = new Date(now);
  date.setDate(date.getDate() + 30);
  return localTodayIso(date);
}

function derivedState(issue: SmartListIssue, now: Date) {
  return issueState(
    {
      status: issue.status,
      dueDate: issue.dueDate,
      reviewDate: issue.reviewDate,
    },
    now,
  );
}

export function issueInSmartBucket(
  issue: SmartListIssue,
  bucket: TaskSmartBucket,
  now: Date = new Date(),
): boolean {
  const today = localTodayIso(now);
  const state = derivedState(issue, now);

  switch (bucket) {
    case "inbox":
      return (
        issue.status === "open" &&
        state === "active" &&
        issue.dueDate === null &&
        issue.areaName === "Inbox"
      );
    case "today":
      return (
        issue.status === "open" &&
        issue.dueDate !== null &&
        issue.dueDate <= today
      );
    case "upcoming":
      return (
        issue.status === "open" &&
        issue.dueDate !== null &&
        issue.dueDate > today
      );
    case "anytime":
      return (
        issue.status === "open" &&
        state === "active" &&
        issue.dueDate === null &&
        issue.areaName !== "Inbox"
      );
    case "someday":
      return issue.status === "open" && state === "dormant";
    case "logbook":
      return issue.status === "resolved";
  }
}

export function issuesForSmartBucket<T extends SmartListIssue>(
  issues: readonly T[],
  bucket: TaskSmartBucket,
  now: Date = new Date(),
): T[] {
  return issues
    .filter((issue) => issueInSmartBucket(issue, bucket, now))
    .sort(compareIssuesForBucket(bucket));
}

export function smartListCounts(
  issues: readonly SmartListIssue[],
  now: Date = new Date(),
): Record<TaskSmartBucket, number> {
  const counts: Record<TaskSmartBucket, number> = {
    inbox: 0,
    today: 0,
    upcoming: 0,
    anytime: 0,
    someday: 0,
    logbook: 0,
  };
  for (const bucket of TASK_SMART_BUCKETS) {
    counts[bucket] = issuesForSmartBucket(issues, bucket, now).length;
  }
  return counts;
}

export function searchIssues<T extends SmartListIssue>(
  issues: readonly T[],
  query: string,
): T[] {
  const trimmed = query.replace(/\s+/g, " ").trim().toLowerCase();
  if (!trimmed) return [];
  return issues.filter((issue) => {
    const hay = `${issue.title}\n${issue.description ?? ""}`.toLowerCase();
    return hay.includes(trimmed);
  });
}

export function createDefaultsForBucket(
  bucket: TaskSmartBucket,
  now: Date = new Date(),
): {
  readonly areaName: string;
  readonly dueDate: string | null;
  readonly reviewDate: string | null;
} {
  switch (bucket) {
    case "today":
      return {
        areaName: "Inbox",
        dueDate: localTodayIso(now),
        reviewDate: null,
      };
    case "upcoming": {
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return {
        areaName: "Inbox",
        dueDate: localTodayIso(tomorrow),
        reviewDate: null,
      };
    }
    case "someday":
      return {
        areaName: "Inbox",
        dueDate: null,
        reviewDate: somedayReviewDateIso(now),
      };
    case "anytime":
      return { areaName: "Home", dueDate: null, reviewDate: null };
    case "inbox":
    case "logbook":
    default:
      return { areaName: "Inbox", dueDate: null, reviewDate: null };
  }
}

function compareIssuesForBucket(
  bucket: TaskSmartBucket,
): (a: SmartListIssue, b: SmartListIssue) => number {
  if (bucket === "logbook") {
    return (a, b) =>
      (b.resolvedAt ?? b.createdAt).localeCompare(a.resolvedAt ?? a.createdAt);
  }
  if (bucket === "today" || bucket === "upcoming") {
    return (a, b) =>
      (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") ||
      b.createdAt.localeCompare(a.createdAt);
  }
  if (bucket === "someday") {
    return (a, b) =>
      (a.reviewDate ?? "9999-12-31").localeCompare(
        b.reviewDate ?? "9999-12-31",
      ) || b.createdAt.localeCompare(a.createdAt);
  }
  return (a, b) => b.createdAt.localeCompare(a.createdAt);
}
