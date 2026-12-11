import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

export type ActivityCategory =
  | "action"
  | "automation"
  | "file"
  | "wiki"
  | "notification"
  | "update";

export type ActivityActor = "agent" | "user" | "system";
export type ActivityStatus = "ok" | "pending" | "failed" | "denied";

export type ActivityItemDto = {
  readonly id: string;
  readonly category: ActivityCategory;
  readonly actor: ActivityActor;
  readonly status: ActivityStatus;
  readonly title: string;
  readonly detail: string | null;
  readonly createdAt: string;
  readonly chatId?: string | null;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
  readonly wikiPageId?: string | null;
  readonly costCents?: number | null;
};

export async function fetchActivityLog(
  category: ActivityCategory | "all" = "all",
  limit = 60,
): Promise<readonly ActivityItemDto[]> {
  const credential = getAuthCookie();
  const url = `${AGENT_URL}/api/activity?category=${encodeURIComponent(category)}&limit=${encodeURIComponent(String(limit))}`;
  const response = await fetch(url, {
    headers: credential ? { authorization: `Bearer ${credential}` } : undefined,
  });

  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Signed out. Sign in again.");
  }

  if (!response.ok) {
    throw new Error("Could not load activity.");
  }

  const data = (await response.json()) as {
    readonly items?: readonly ActivityItemDto[];
  };
  return Array.isArray(data.items) ? data.items : [];
}
