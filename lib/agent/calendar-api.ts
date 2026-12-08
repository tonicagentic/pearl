/**
 * Thin Google Calendar REST helpers for the session-free local chat path.
 * Tokens come from Vercel Connect via getCalendarUserToken — never stored here.
 */

import { getCalendarUserToken } from "@/lib/connections/tokens";

export type CalendarListEntry = {
  readonly id: string;
  readonly summary: string | null;
  readonly primary: boolean;
  readonly timeZone: string | null;
};

export type CalendarEventSummary = {
  readonly id: string;
  readonly summary: string | null;
  readonly description: string | null;
  readonly location: string | null;
  readonly status: string | null;
  readonly htmlLink: string | null;
  readonly start: string | null;
  readonly end: string | null;
  readonly allDay: boolean;
};

async function calendarFetch<T>(
  token: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    throw new Error(
      `Calendar ${init?.method ?? "GET"} ${path} → ${res.status}` +
        (res.status === 403
          ? " (missing scope — reconnect Google Calendar in Settings)"
          : "") +
        `: ${detail}`,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function eventTime(
  value:
    | { readonly dateTime?: string; readonly date?: string }
    | undefined,
): { readonly value: string | null; readonly allDay: boolean } {
  if (!value) return { value: null, allDay: false };
  if (typeof value.dateTime === "string" && value.dateTime) {
    return { value: value.dateTime, allDay: false };
  }
  if (typeof value.date === "string" && value.date) {
    return { value: value.date, allDay: true };
  }
  return { value: null, allDay: false };
}

function summarizeEvent(raw: {
  readonly id?: string;
  readonly summary?: string;
  readonly description?: string;
  readonly location?: string;
  readonly status?: string;
  readonly htmlLink?: string;
  readonly start?: { dateTime?: string; date?: string };
  readonly end?: { dateTime?: string; date?: string };
}): CalendarEventSummary {
  const start = eventTime(raw.start);
  const end = eventTime(raw.end);
  return {
    id: raw.id ?? "",
    summary: raw.summary ?? null,
    description: raw.description?.slice(0, 2_000) ?? null,
    location: raw.location ?? null,
    status: raw.status ?? null,
    htmlLink: raw.htmlLink ?? null,
    start: start.value,
    end: end.value,
    allDay: start.allDay,
  };
}

/** Resolve a Calendar bearer for the signed-in user, or a clear error object. */
export async function resolveCalendarToken(userId: string): Promise<
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  try {
    const token = await getCalendarUserToken(userId);
    return { ok: true, token };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "Calendar token unavailable. Connect Google Calendar in Settings.",
    };
  }
}

export async function listCalendars(
  token: string,
): Promise<readonly CalendarListEntry[]> {
  const data = await calendarFetch<{
    items?: {
      id?: string;
      summary?: string;
      primary?: boolean;
      timeZone?: string;
    }[];
  }>(token, "users/me/calendarList?maxResults=50");
  return (data.items ?? [])
    .filter((item) => typeof item.id === "string" && item.id)
    .map((item) => ({
      id: item.id!,
      summary: item.summary ?? null,
      primary: Boolean(item.primary),
      timeZone: item.timeZone ?? null,
    }));
}

export async function listCalendarEvents(
  token: string,
  input: {
    readonly calendarId?: string | null;
    readonly timeMin?: string | null;
    readonly timeMax?: string | null;
    readonly query?: string | null;
    readonly maxResults?: number | null;
  } = {},
): Promise<readonly CalendarEventSummary[]> {
  const calendarId = encodeURIComponent(
    (input.calendarId?.trim() || "primary").trim(),
  );
  const params = new URLSearchParams();
  params.set("singleEvents", "true");
  params.set("orderBy", "startTime");
  params.set(
    "maxResults",
    String(Math.min(Math.max(input.maxResults ?? 20, 1), 50)),
  );
  if (input.timeMin?.trim()) params.set("timeMin", input.timeMin.trim());
  if (input.timeMax?.trim()) params.set("timeMax", input.timeMax.trim());
  if (input.query?.trim()) params.set("q", input.query.trim());

  const data = await calendarFetch<{
    items?: {
      id?: string;
      summary?: string;
      description?: string;
      location?: string;
      status?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }[];
  }>(token, `calendars/${calendarId}/events?${params}`);

  return (data.items ?? []).map(summarizeEvent);
}

export async function getCalendarEvent(
  token: string,
  input: {
    readonly calendarId?: string | null;
    readonly eventId: string;
  },
): Promise<CalendarEventSummary> {
  const calendarId = encodeURIComponent(
    (input.calendarId?.trim() || "primary").trim(),
  );
  const eventId = encodeURIComponent(input.eventId.trim());
  const raw = await calendarFetch<{
    id?: string;
    summary?: string;
    description?: string;
    location?: string;
    status?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  }>(token, `calendars/${calendarId}/events/${eventId}`);
  return summarizeEvent(raw);
}
