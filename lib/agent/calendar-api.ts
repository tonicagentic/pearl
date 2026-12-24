/**
 * Thin Google Calendar REST helpers for the session-free local chat path.
 * Tokens come from Vercel Connect via getCalendarUserToken — never stored here.
 */

import { getCalendarUserToken } from "@/lib/connections/tokens";
import {
  demoFixtureForUser,
  demoFixtureToken,
  fixtureFromDemoToken,
} from "@/lib/demo/integration-fixtures";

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
export async function resolveCalendarToken(
  userId: string,
  accountId?: string | null,
): Promise<
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  const demo = await demoFixtureForUser(userId);
  if (
    demo?.integrations.some(
      (integration) => integration.id === "google-calendar",
    )
  ) {
    return { ok: true, token: demoFixtureToken(demo.id) };
  }
  try {
    const token = await getCalendarUserToken(userId, accountId);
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
  const demo = fixtureFromDemoToken(token);
  if (demo) {
    return [
      {
        id: "primary",
        summary: `${demo.identity.displayName}'s calendar`,
        primary: true,
        timeZone: demo.identity.timezone,
      },
    ];
  }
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
  const demo = fixtureFromDemoToken(token);
  if (demo) {
    const min = input.timeMin ? Date.parse(input.timeMin) : Number.NEGATIVE_INFINITY;
    const max = input.timeMax ? Date.parse(input.timeMax) : Number.POSITIVE_INFINITY;
    const query = input.query?.trim().toLowerCase();
    return demo.calendar
      .filter((event) => {
        const start = Date.parse(event.start);
        return (
          start >= min &&
          start <= max &&
          (!query ||
            event.summary.toLowerCase().includes(query) ||
            event.description.toLowerCase().includes(query))
        );
      })
      .slice(0, input.maxResults ?? 20)
      .map((event) => ({
        id: event.id,
        summary: event.summary,
        description: event.description,
        location: event.location ?? null,
        status: "confirmed",
        htmlLink: null,
        start: event.start,
        end: event.end,
        allDay: false,
      }));
  }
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
  const demo = fixtureFromDemoToken(token);
  if (demo) {
    const event = demo.calendar.find((candidate) => candidate.id === input.eventId);
    if (!event) throw new Error("Demo calendar event not found.");
    return {
      id: event.id,
      summary: event.summary,
      description: event.description,
      location: event.location ?? null,
      status: "confirmed",
      htmlLink: null,
      start: event.start,
      end: event.end,
      allDay: false,
    };
  }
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

export type CalendarEventWriteInput = {
  readonly calendarId?: string | null;
  readonly summary: string;
  readonly start: string;
  readonly end: string;
  /** True for all-day YYYY-MM-DD dates; false/omitted for ISO-8601 dateTime. */
  readonly allDay?: boolean | null;
  readonly timeZone?: string | null;
  readonly description?: string | null;
  readonly location?: string | null;
  readonly attendees?: readonly string[] | null;
};

function buildEventTime(
  value: string,
  allDay: boolean,
  timeZone?: string | null,
): { date: string } | { dateTime: string; timeZone?: string } {
  const trimmed = value.trim();
  if (allDay || /^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { date: trimmed.slice(0, 10) };
  }
  return timeZone?.trim()
    ? { dateTime: trimmed, timeZone: timeZone.trim() }
    : { dateTime: trimmed };
}

export async function createCalendarEvent(
  token: string,
  input: CalendarEventWriteInput,
): Promise<CalendarEventSummary> {
  const demo = fixtureFromDemoToken(token);
  if (demo) {
    return {
      id: `demo-created-${Date.now()}`,
      summary: input.summary,
      description: input.description ?? null,
      location: input.location ?? null,
      status: "confirmed",
      htmlLink: null,
      start: input.start,
      end: input.end,
      allDay: Boolean(input.allDay),
    };
  }
  const calendarId = encodeURIComponent(
    (input.calendarId?.trim() || "primary").trim(),
  );
  const allDay = Boolean(input.allDay);
  const body: Record<string, unknown> = {
    summary: input.summary.trim(),
    start: buildEventTime(input.start, allDay, input.timeZone),
    end: buildEventTime(input.end, allDay, input.timeZone),
  };
  if (input.description?.trim()) body.description = input.description.trim();
  if (input.location?.trim()) body.location = input.location.trim();
  if (input.attendees && input.attendees.length > 0) {
    body.attendees = input.attendees
      .map((email) => email.trim())
      .filter(Boolean)
      .map((email) => ({ email }));
  }

  const raw = await calendarFetch<{
    id?: string;
    summary?: string;
    description?: string;
    location?: string;
    status?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  }>(token, `calendars/${calendarId}/events`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return summarizeEvent(raw);
}

export async function updateCalendarEvent(
  token: string,
  input: {
    readonly calendarId?: string | null;
    readonly eventId: string;
    readonly summary?: string | null;
    readonly start?: string | null;
    readonly end?: string | null;
    readonly allDay?: boolean | null;
    readonly timeZone?: string | null;
    readonly description?: string | null;
    readonly location?: string | null;
    readonly attendees?: readonly string[] | null;
  },
): Promise<CalendarEventSummary> {
  const calendarId = encodeURIComponent(
    (input.calendarId?.trim() || "primary").trim(),
  );
  const eventId = encodeURIComponent(input.eventId.trim());
  const allDay = Boolean(input.allDay);
  const body: Record<string, unknown> = {};
  if (input.summary != null) body.summary = input.summary.trim();
  if (input.start != null) {
    body.start = buildEventTime(input.start, allDay, input.timeZone);
  }
  if (input.end != null) {
    body.end = buildEventTime(input.end, allDay, input.timeZone);
  }
  if (input.description !== undefined) {
    body.description = input.description?.trim() ?? "";
  }
  if (input.location !== undefined) {
    body.location = input.location?.trim() ?? "";
  }
  if (input.attendees != null) {
    body.attendees = input.attendees
      .map((email) => email.trim())
      .filter(Boolean)
      .map((email) => ({ email }));
  }

  const raw = await calendarFetch<{
    id?: string;
    summary?: string;
    description?: string;
    location?: string;
    status?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  }>(token, `calendars/${calendarId}/events/${eventId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return summarizeEvent(raw);
}

export async function deleteCalendarEvent(
  token: string,
  input: {
    readonly calendarId?: string | null;
    readonly eventId: string;
  },
): Promise<void> {
  const calendarId = encodeURIComponent(
    (input.calendarId?.trim() || "primary").trim(),
  );
  const eventId = encodeURIComponent(input.eventId.trim());
  await calendarFetch<void>(
    token,
    `calendars/${calendarId}/events/${eventId}`,
    { method: "DELETE" },
  );
}
