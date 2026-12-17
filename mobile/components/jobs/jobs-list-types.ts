import type { ChatListItem } from "@/src/chats-client";

export interface JobsListActionHandlers {
  readonly onArchive: (job: ChatListItem) => void;
  readonly onMoveToProject: (job: ChatListItem) => void;
  readonly onRemoveFromProject: (job: ChatListItem) => void;
  readonly onRename: (job: ChatListItem) => void;
}

export interface JobsListSection {
  readonly id: string;
  readonly title?: string;
  /** Project folders show a folder mark. The Sessions header does not. */
  readonly icon?: "folder";
  readonly jobs: readonly ChatListItem[];
}

export interface JobsListProps {
  readonly jobs: readonly ChatListItem[];
  readonly sections?: readonly JobsListSection[];
  /** Folder headers already name the project, so rows can skip the chip. */
  readonly showProjectChip?: boolean;
  readonly projectNames: ReadonlyMap<string, string>;
  readonly contentBottom: number;
  readonly hasNextPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly onLoadMore: () => void;
  readonly onRefresh: () => Promise<void>;
  readonly onOpenJob: (job: ChatListItem) => void;
  readonly actions: JobsListActionHandlers;
}

/** Compact iMessage-style timestamp (e.g. "2m", "4:15 PM", "Yesterday", "Fri", "Dec 8"). */
export function formatJobTimestamp(iso: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "";
  const diffMs = Math.max(0, nowMs - parsed);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Now";
  if (diffMin < 60) return `${diffMin}m`;

  const date = new Date(parsed);
  const now = new Date(nowMs);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfYesterday = startOfToday - 86_400_000;

  if (parsed >= startOfToday) {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  if (parsed >= startOfYesterday) {
    return "Yesterday";
  }
  if (nowMs - parsed < 6 * 86_400_000) {
    return date.toLocaleDateString(undefined, { weekday: "short" });
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function previewCopyForJob(item: ChatListItem): string {
  const preview = item.lastMessagePreview?.trim();
  if (item.presence === "waiting") {
    return preview ? `Needs reply · ${preview}` : "Waiting for your reply";
  }
  if (item.presence === "working") {
    return preview ? `Working · ${preview}` : "Pearl is working on this…";
  }
  if (preview) return preview;
  return item.isAutomation ? "Scheduled job run" : "Session";
}
