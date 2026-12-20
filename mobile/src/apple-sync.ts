/**
 * On-device Apple Calendar, Reminders (EventKit via expo-calendar), and
 * Contacts (via expo-contacts) sync + cloud action executor for iOS.
 *
 * Native modules are loaded lazily so older OTA binaries (prior to an EAS
 * build including expo-calendar / expo-contacts) and Jest degrade gracefully.
 */

import { Linking, Platform } from "react-native";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

type ExpoCalendarModule = typeof import("expo-calendar");
type ExpoContactsModule = typeof import("expo-contacts");

export type AppleSyncKind = "calendar" | "reminders" | "contacts";

export type AppleSyncKindStatus = {
  readonly kind: AppleSyncKind;
  readonly enabled: boolean;
  readonly lastSyncedAt: string | null;
  readonly lastSyncedDevice: {
    readonly deviceId: string | null;
    readonly deviceName: string | null;
  };
  readonly selectedSourceIds: readonly string[];
  readonly itemCount: number;
};

export type AppleDeviceActionDto = {
  readonly id: string;
  readonly kind:
    | "create_calendar_event"
    | "create_reminder"
    | "complete_reminder";
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
};

export type AppleSyncStatusResponse = {
  readonly sources: Record<AppleSyncKind, AppleSyncKindStatus>;
  readonly pendingActions: readonly AppleDeviceActionDto[];
};

export type DeviceAppleSource = {
  readonly id: string;
  readonly title: string;
  readonly color?: string;
  readonly allowsModifications: boolean;
};

export type ApplePermissionState =
  | "granted"
  | "denied"
  | "undetermined"
  | "unavailable";

let calendarModuleCache: ExpoCalendarModule | null | undefined;
let contactsModuleCache: ExpoContactsModule | null | undefined;
const APPLE_SYNC_DEVICE_KEY = "pearl.apple_sync.device.v1";

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

function loadExpoCalendar(): ExpoCalendarModule | null {
  if (Platform.OS !== "ios") return null;
  if (calendarModuleCache !== undefined) return calendarModuleCache;
  try {
    calendarModuleCache = require("expo-calendar") as ExpoCalendarModule;
  } catch {
    calendarModuleCache = null;
  }
  return calendarModuleCache;
}

function loadExpoContacts(): ExpoContactsModule | null {
  if (Platform.OS !== "ios") return null;
  if (contactsModuleCache !== undefined) return contactsModuleCache;
  try {
    contactsModuleCache = require("expo-contacts") as ExpoContactsModule;
  } catch {
    contactsModuleCache = null;
  }
  return contactsModuleCache;
}

export function isAppleCalendarNativeAvailable(): boolean {
  return loadExpoCalendar() !== null;
}

export function isAppleContactsNativeAvailable(): boolean {
  return loadExpoContacts() !== null;
}

export function openDeviceSettings(): void {
  void Linking.openSettings().catch(() => {});
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const credential = getAuthCookie();
  return {
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
    ...(extra ?? {}),
  };
}

async function getOrCreateAppleSyncDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(
    APPLE_SYNC_DEVICE_KEY,
    SECURE_STORE_OPTIONS,
  );
  if (existing?.trim()) return existing.trim();
  const generated = `ios-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  await SecureStore.setItemAsync(
    APPLE_SYNC_DEVICE_KEY,
    generated,
    SECURE_STORE_OPTIONS,
  );
  return generated;
}

async function syncDeviceMetadata(): Promise<{
  readonly deviceId: string;
  readonly deviceName: string | null;
}> {
  const deviceId = await getOrCreateAppleSyncDeviceId();
  const named =
    typeof Constants.deviceName === "string"
      ? Constants.deviceName.trim()
      : "";
  return {
    deviceId,
    deviceName: named || "iPhone",
  };
}

async function readJson<T>(res: Response): Promise<T> {
  if (res.status === 401) {
    sessionInvalid();
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error ?? `Request failed (${res.status}).`);
  }
  return (await res.json()) as T;
}

function mapPermissionStatus(
  status: string | undefined,
): ApplePermissionState {
  if (status === "granted") return "granted";
  if (status === "denied") return "denied";
  return "undetermined";
}

export async function getApplePermissionStatus(
  kind: AppleSyncKind,
): Promise<ApplePermissionState> {
  if (Platform.OS !== "ios") return "unavailable";
  try {
    if (kind === "calendar") {
      const cal = loadExpoCalendar();
      if (!cal) return "unavailable";
      const perm = await cal.getCalendarPermissions(false);
      return mapPermissionStatus(perm.status);
    }
    if (kind === "reminders") {
      const cal = loadExpoCalendar();
      if (!cal) return "unavailable";
      const perm = await cal.getRemindersPermissions();
      return mapPermissionStatus(perm.status);
    }
    const contacts = loadExpoContacts();
    if (!contacts) return "unavailable";
    const perm = await contacts.getPermissionsAsync();
    return mapPermissionStatus(perm.status);
  } catch {
    return "unavailable";
  }
}

export async function requestApplePermission(
  kind: AppleSyncKind,
): Promise<ApplePermissionState> {
  if (Platform.OS !== "ios") return "unavailable";
  try {
    if (kind === "calendar") {
      const cal = loadExpoCalendar();
      if (!cal) return "unavailable";
      const perm = await cal.requestCalendarPermissions(false);
      return mapPermissionStatus(perm.status);
    }
    if (kind === "reminders") {
      const cal = loadExpoCalendar();
      if (!cal) return "unavailable";
      const perm = await cal.requestRemindersPermissions();
      return mapPermissionStatus(perm.status);
    }
    const contacts = loadExpoContacts();
    if (!contacts) return "unavailable";
    const perm = await contacts.requestPermissionsAsync();
    return mapPermissionStatus(perm.status);
  } catch {
    return "unavailable";
  }
}

export async function listDeviceAppleCalendars(): Promise<
  readonly DeviceAppleSource[]
> {
  const cal = loadExpoCalendar();
  if (!cal) return [];
  const calendars = await cal.getCalendars(cal.EntityTypes.EVENT);
  return calendars.map((row) => ({
    id: row.id,
    title: row.title || "Calendar",
    color: row.color,
    allowsModifications: Boolean(row.allowsModifications),
  }));
}

export async function listDeviceAppleReminderLists(): Promise<
  readonly DeviceAppleSource[]
> {
  const cal = loadExpoCalendar();
  if (!cal) return [];
  const lists = await cal.getCalendars(cal.EntityTypes.REMINDER);
  return lists.map((row) => ({
    id: row.id,
    title: row.title || "Reminders",
    color: row.color,
    allowsModifications: Boolean(row.allowsModifications),
  }));
}

export async function fetchAppleSyncStatus(): Promise<AppleSyncStatusResponse> {
  const res = await fetch(`${AGENT_URL}/api/apple-sync/status`, {
    headers: authHeaders(),
  });
  return readJson<AppleSyncStatusResponse>(res);
}

export async function disconnectAppleSource(
  kind: AppleSyncKind,
): Promise<void> {
  const res = await fetch(`${AGENT_URL}/api/apple-sync/${kind}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  await readJson<{ ok: boolean }>(res);
}

async function ackAction(
  actionId: string,
  status: "applied" | "failed",
  error?: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `${AGENT_URL}/api/apple-sync/actions/${encodeURIComponent(actionId)}/ack`,
      {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ status, ...(error ? { error } : {}) }),
      },
    );
    if (res.status === 401) {
      sessionInvalid();
      return false;
    }
    return res.ok;
  } catch {
    return false;
  }
}

export async function executePendingAppleActions(
  actions: readonly AppleDeviceActionDto[],
): Promise<number> {
  if (actions.length === 0) return 0;
  const cal = loadExpoCalendar();
  if (!cal) return 0;

  let ackedAppliedCount = 0;

  for (const action of actions) {
    try {
      if (action.kind === "create_calendar_event") {
        const perm = await cal.getCalendarPermissions(false);
        if (perm.status !== "granted") continue;
        const calendars = await cal.getCalendars(cal.EntityTypes.EVENT);
        const requestedId =
          typeof action.payload.calendarId === "string"
            ? action.payload.calendarId
            : null;
        const target =
          (requestedId
            ? calendars.find((row) => row.id === requestedId)
            : null) ??
          calendars.find((row) => row.allowsModifications) ??
          calendars[0];
        if (!target) {
          await ackAction(action.id, "failed", "No writable Apple Calendar.");
          continue;
        }
        const startStr = String(action.payload.startAt ?? "");
        const endStr = String(action.payload.endAt ?? startStr);
        await target.createEvent({
          title: String(action.payload.title ?? "Event"),
          startDate: new Date(startStr),
          endDate: new Date(endStr),
          allDay: Boolean(action.payload.allDay),
          location:
            typeof action.payload.location === "string"
              ? action.payload.location
              : undefined,
          notes:
            typeof action.payload.notes === "string"
              ? action.payload.notes
              : undefined,
        });
        const acked = await ackAction(action.id, "applied");
        if (acked) {
          ackedAppliedCount += 1;
        }
      } else if (action.kind === "create_reminder") {
        const perm = await cal.getRemindersPermissions();
        if (perm.status !== "granted") continue;
        const lists = await cal.getCalendars(cal.EntityTypes.REMINDER);
        const requestedId =
          typeof action.payload.listId === "string"
            ? action.payload.listId
            : null;
        const requestedTitle =
          typeof action.payload.listTitle === "string"
            ? action.payload.listTitle.toLowerCase()
            : null;
        const target =
          (requestedId ? lists.find((row) => row.id === requestedId) : null) ??
          (requestedTitle
            ? lists.find((row) =>
                (row.title ?? "").toLowerCase().includes(requestedTitle),
              )
            : null) ??
          lists.find((row) => row.allowsModifications) ??
          lists[0];
        if (!target) {
          await ackAction(action.id, "failed", "No writable Reminders list.");
          continue;
        }
        const dueStr =
          typeof action.payload.dueAt === "string" && action.payload.dueAt
            ? action.payload.dueAt
            : null;
        await target.createReminder({
          title: String(action.payload.title ?? "Reminder"),
          notes:
            typeof action.payload.notes === "string"
              ? action.payload.notes
              : undefined,
          dueDate: dueStr ? new Date(dueStr) : undefined,
        });
        const acked = await ackAction(action.id, "applied");
        if (acked) {
          ackedAppliedCount += 1;
        }
      } else if (action.kind === "complete_reminder") {
        const perm = await cal.getRemindersPermissions();
        if (perm.status !== "granted") continue;
        const reminderId = String(action.payload.reminderId ?? "");
        if (!reminderId) {
          await ackAction(action.id, "failed", "Missing reminderId.");
          continue;
        }
        const reminder = await cal.ExpoCalendarReminder.get(reminderId);
        const completed = action.payload.completed !== false;
        await reminder.update({
          completed,
          completionDate: completed ? new Date() : undefined,
        });
        const acked = await ackAction(action.id, "applied");
        if (acked) {
          ackedAppliedCount += 1;
        }
      }
    } catch (cause) {
      await ackAction(
        action.id,
        "failed",
        cause instanceof Error ? cause.message : "Device action failed.",
      );
    }
  }

  return ackedAppliedCount;
}

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

export async function syncAppleCalendar(
  selectedSourceIds?: readonly string[],
  allowFollowUp = true,
): Promise<{ readonly synced: number; readonly lastSyncedAt: string }> {
  const cal = loadExpoCalendar();
  if (!cal) {
    throw new Error(
      "Apple Calendar requires the latest Pearl iOS build with EventKit support.",
    );
  }
  const perm = await cal.getCalendarPermissions(false);
  if (perm.status !== "granted") {
    throw new Error("Calendar permission is not granted.");
  }

  const allCalendars = await cal.getCalendars(cal.EntityTypes.EVENT);
  const byId = new Map(allCalendars.map((c) => [c.id, c]));
  const chosenIds =
    selectedSourceIds && selectedSourceIds.length > 0
      ? selectedSourceIds.filter((id) => byId.has(id))
      : allCalendars.map((c) => c.id);

  const now = Date.now();
  const startDate = new Date(now - 14 * 86_400_000);
  const endDate = new Date(now + 90 * 86_400_000);

  const rawEvents =
    chosenIds.length > 0
      ? await cal.listEvents(chosenIds, startDate, endDate)
      : [];

  const events = rawEvents
    .map((ev) => {
      const startIso = toIsoString(ev.startDate);
      const endIso = toIsoString(ev.endDate) ?? startIso;
      if (!ev.id || !startIso || !endIso) return null;
      const calMeta = byId.get(ev.calendarId);
      return {
        externalId: ev.id,
        calendarId: ev.calendarId,
        calendarTitle: calMeta?.title ?? null,
        title: ev.title?.trim() || "Untitled",
        notes: ev.notes?.slice(0, 4000) ?? null,
        location: ev.location?.slice(0, 500) ?? null,
        startAt: startIso,
        endAt: endIso,
        allDay: Boolean(ev.allDay),
        url: typeof ev.url === "string" ? ev.url.slice(0, 1000) : null,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .slice(0, 2000);
  const device = await syncDeviceMetadata();

  const res = await fetch(`${AGENT_URL}/api/apple-sync/calendar`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      selectedSourceIds: chosenIds,
      device,
      events,
    }),
  });
  const result = await readJson<{
    synced: number;
    lastSyncedAt: string;
    pendingActions?: AppleDeviceActionDto[];
  }>(res);

  if (allowFollowUp && result.pendingActions && result.pendingActions.length > 0) {
    const ackedApplied = await executePendingAppleActions(result.pendingActions);
    if (ackedApplied > 0) {
      // Single non-recursive follow-up sync after acknowledged writes so Pearl sees the new event.
      return syncAppleCalendar(chosenIds, false);
    }
  }

  return { synced: result.synced, lastSyncedAt: result.lastSyncedAt };
}

export async function syncAppleReminders(
  selectedSourceIds?: readonly string[],
  allowFollowUp = true,
): Promise<{ readonly synced: number; readonly lastSyncedAt: string }> {
  const cal = loadExpoCalendar();
  if (!cal) {
    throw new Error(
      "Apple Reminders requires the latest Pearl iOS build with EventKit support.",
    );
  }
  const perm = await cal.getRemindersPermissions();
  if (perm.status !== "granted") {
    throw new Error("Reminders permission is not granted.");
  }

  const allLists = await cal.getCalendars(cal.EntityTypes.REMINDER);
  const byId = new Map(allLists.map((l) => [l.id, l]));
  const chosenLists =
    selectedSourceIds && selectedSourceIds.length > 0
      ? allLists.filter((l) => selectedSourceIds.includes(l.id))
      : allLists;

  const collected: {
    externalId: string;
    listId: string;
    listTitle: string | null;
    title: string;
    notes: string | null;
    dueAt: string | null;
    completed: boolean;
    priority: number;
  }[] = [];

  for (const list of chosenLists) {
    const items = await list.listReminders(null, null, null);
    for (const item of items) {
      if (!item.id) continue;
      collected.push({
        externalId: item.id,
        listId: list.id,
        listTitle: list.title ?? null,
        title: item.title?.trim() || "Untitled reminder",
        notes: item.notes?.slice(0, 4000) ?? null,
        dueAt: toIsoString(item.dueDate),
        completed: Boolean(item.completed),
        priority: 0,
      });
      if (collected.length >= 2000) break;
    }
    if (collected.length >= 2000) break;
  }
  const device = await syncDeviceMetadata();

  const res = await fetch(`${AGENT_URL}/api/apple-sync/reminders`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      selectedSourceIds: chosenLists.map((l) => l.id),
      device,
      reminders: collected,
    }),
  });
  const result = await readJson<{
    synced: number;
    lastSyncedAt: string;
    pendingActions?: AppleDeviceActionDto[];
  }>(res);

  if (allowFollowUp && result.pendingActions && result.pendingActions.length > 0) {
    const ackedApplied = await executePendingAppleActions(result.pendingActions);
    if (ackedApplied > 0) {
      return syncAppleReminders(
        chosenLists.map((l) => l.id),
        false,
      );
    }
  }

  return { synced: result.synced, lastSyncedAt: result.lastSyncedAt };
}

export async function syncAppleContacts(): Promise<{
  readonly synced: number;
  readonly lastSyncedAt: string;
}> {
  const contactsMod = loadExpoContacts();
  if (!contactsMod) {
    throw new Error(
      "Apple Contacts requires the latest Pearl iOS build with Contacts support.",
    );
  }
  const perm = await contactsMod.getPermissionsAsync();
  if (perm.status !== "granted") {
    throw new Error("Contacts permission is not granted.");
  }

  const { Contact, ContactField } = contactsMod;
  const fields = [
    ContactField.FULL_NAME,
    ContactField.GIVEN_NAME,
    ContactField.FAMILY_NAME,
    ContactField.COMPANY,
    ContactField.EMAILS,
    ContactField.PHONES,
    ContactField.BIRTHDAY,
  ] as const;

  const detailsList = await Contact.getAllDetails(fields, { limit: 2500 });
  const contacts = detailsList
    .map((row, index) => {
      const rec = row as {
        id?: string;
        fullName?: string | null;
        givenName?: string | null;
        familyName?: string | null;
        company?: string | null;
        emails?: readonly { address?: string }[] | null;
        phones?: readonly { number?: string }[] | null;
        birthday?: { year?: number; month?: number; day?: number } | null;
      };
      const fullName =
        rec.fullName?.trim() ||
        [rec.givenName?.trim(), rec.familyName?.trim()]
          .filter(Boolean)
          .join(" ") ||
        rec.company?.trim() ||
        "";
      if (!fullName) return null;
      const emails = (rec.emails ?? [])
        .map((e) => e.address?.trim() ?? "")
        .filter(Boolean)
        .slice(0, 20);
      const phones = (rec.phones ?? [])
        .map((p) => p.number?.trim() ?? "")
        .filter(Boolean)
        .slice(0, 20);
      const bday = rec.birthday
        ? [
            rec.birthday.year ? String(rec.birthday.year).padStart(4, "0") : null,
            rec.birthday.month
              ? String(rec.birthday.month).padStart(2, "0")
              : null,
            rec.birthday.day
              ? String(rec.birthday.day).padStart(2, "0")
              : null,
          ]
            .filter(Boolean)
            .join("-") || null
        : null;
      return {
        externalId: rec.id || `contact-${index}-${fullName.slice(0, 32)}`,
        fullName: fullName.slice(0, 300),
        givenName: rec.givenName?.trim().slice(0, 150) || null,
        familyName: rec.familyName?.trim().slice(0, 150) || null,
        company: rec.company?.trim().slice(0, 200) || null,
        emails,
        phones,
        birthday: bday,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .slice(0, 5000);
  const device = await syncDeviceMetadata();

  const res = await fetch(`${AGENT_URL}/api/apple-sync/contacts`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ device, contacts }),
  });
  return readJson<{ synced: number; lastSyncedAt: string }>(res);
}

let lastForegroundSyncMs = 0;
const FOREGROUND_SYNC_MIN_INTERVAL_MS = 5 * 60_000;

/**
 * Quietly refreshes any enabled Apple sources (Calendar, Reminders, Contacts)
 * and flushes queued cloud-to-phone EventKit writes when the iOS app wakes.
 */
export async function syncEnabledAppleSources(options?: {
  readonly force?: boolean;
}): Promise<void> {
  if (Platform.OS !== "ios") return;
  if (!getAuthCookie()) return;
  const now = Date.now();
  if (
    !options?.force &&
    now - lastForegroundSyncMs < FOREGROUND_SYNC_MIN_INTERVAL_MS
  ) {
    return;
  }
  lastForegroundSyncMs = now;

  try {
    const status = await fetchAppleSyncStatus();
    if (status.pendingActions.length > 0) {
      await executePendingAppleActions(status.pendingActions);
    }
    if (status.sources.calendar.enabled) {
      await syncAppleCalendar(status.sources.calendar.selectedSourceIds).catch(
        () => {},
      );
    }
    if (status.sources.reminders.enabled) {
      await syncAppleReminders(
        status.sources.reminders.selectedSourceIds,
      ).catch(() => {});
    }
    if (status.sources.contacts.enabled) {
      await syncAppleContacts().catch(() => {});
    }
  } catch {
    // Non-fatal background sync — never interrupt user interaction.
  }
}
