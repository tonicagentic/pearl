import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import {
  decryptNullableUserField,
  decryptUserField,
  decryptUserStringArray,
  encryptNullableUserField,
  encryptUserField,
  encryptUserStringArray,
  getOrCreateUserDataKey,
  getUserDataKeyIfPresent,
} from "@/lib/crypto/user-envelope";
import { db } from "@/lib/db/client";
import {
  appleCalendarEvent,
  appleContactRecord,
  appleDeviceAction,
  appleDeviceSyncState,
  appleReminderItem,
  type AppleDeviceActionKind,
  type AppleSyncKind,
} from "@/lib/db/schema";

export const APPLE_SYNC_KINDS = ["calendar", "reminders", "contacts"] as const;

export function isAppleSyncKind(value: unknown): value is AppleSyncKind {
  return (
    value === "calendar" || value === "reminders" || value === "contacts"
  );
}

export const appleCalendarEventInputSchema = z.object({
  externalId: z.string().min(1).max(256),
  calendarId: z.string().min(1).max(256),
  calendarTitle: z.string().max(256).nullish(),
  title: z.string().min(1).max(500),
  notes: z.string().max(4000).nullish(),
  location: z.string().max(500).nullish(),
  startAt: z.string().min(1),
  endAt: z.string().min(1),
  allDay: z.boolean().optional().default(false),
  url: z.string().max(1000).nullish(),
});

export const appleCalendarSyncPayloadSchema = z.object({
  selectedSourceIds: z.array(z.string().max(256)).max(100).optional().default([]),
  device: z
    .object({
      deviceId: z.string().min(1).max(128),
      deviceName: z.string().min(1).max(200).nullish(),
    })
    .optional(),
  events: z.array(appleCalendarEventInputSchema).max(2000),
});

export const appleReminderInputSchema = z.object({
  externalId: z.string().min(1).max(256),
  listId: z.string().min(1).max(256),
  listTitle: z.string().max(256).nullish(),
  title: z.string().min(1).max(500),
  notes: z.string().max(4000).nullish(),
  dueAt: z.string().nullish(),
  completed: z.boolean().optional().default(false),
  priority: z.number().int().min(0).max(9).optional().default(0),
});

export const appleRemindersSyncPayloadSchema = z.object({
  selectedSourceIds: z.array(z.string().max(256)).max(100).optional().default([]),
  device: z
    .object({
      deviceId: z.string().min(1).max(128),
      deviceName: z.string().min(1).max(200).nullish(),
    })
    .optional(),
  reminders: z.array(appleReminderInputSchema).max(2000),
});

export const appleContactInputSchema = z.object({
  externalId: z.string().min(1).max(256),
  fullName: z.string().min(1).max(300),
  givenName: z.string().max(150).nullish(),
  familyName: z.string().max(150).nullish(),
  company: z.string().max(200).nullish(),
  emails: z.array(z.string().max(320)).max(20).optional().default([]),
  phones: z.array(z.string().max(64)).max(20).optional().default([]),
  birthday: z.string().max(32).nullish(),
});

export const appleContactsSyncPayloadSchema = z.object({
  device: z
    .object({
      deviceId: z.string().min(1).max(128),
      deviceName: z.string().min(1).max(200).nullish(),
    })
    .optional(),
  contacts: z.array(appleContactInputSchema).max(5000),
});

export type AppleSyncDeviceDescriptor = {
  readonly deviceId: string | null;
  readonly deviceName: string | null;
};

export type AppleSyncKindStatus = {
  readonly kind: AppleSyncKind;
  readonly enabled: boolean;
  readonly lastSyncedAt: string | null;
  readonly lastSyncedDevice: AppleSyncDeviceDescriptor;
  readonly selectedSourceIds: readonly string[];
  readonly itemCount: number;
};

export type AppleDeviceActionDto = {
  readonly id: string;
  readonly kind: AppleDeviceActionKind;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
};

function parseDateOrNull(raw: string | null | undefined): Date | null {
  if (!raw?.trim()) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function getAppleSyncStatus(userId: string): Promise<{
  readonly sources: Record<AppleSyncKind, AppleSyncKindStatus>;
  readonly pendingActions: readonly AppleDeviceActionDto[];
}> {
  const [states, actions] = await Promise.all([
    db
      .select()
      .from(appleDeviceSyncState)
      .where(eq(appleDeviceSyncState.userId, userId)),
    listPendingAppleDeviceActions(userId),
  ]);

  const byKind = new Map(states.map((row) => [row.kind, row]));
  const makeStatus = (kind: AppleSyncKind): AppleSyncKindStatus => {
    const row = byKind.get(kind);
    return {
      kind,
      enabled: row?.enabled ?? false,
      lastSyncedAt: row?.lastSyncedAt?.toISOString() ?? null,
      lastSyncedDevice: {
        deviceId: row?.lastSyncDeviceId ?? null,
        deviceName: row?.lastSyncDeviceName ?? null,
      },
      selectedSourceIds: row?.selectedSourceIds ?? [],
      itemCount: row?.itemCount ?? 0,
    };
  };

  return {
    sources: {
      calendar: makeStatus("calendar"),
      reminders: makeStatus("reminders"),
      contacts: makeStatus("contacts"),
    },
    pendingActions: actions,
  };
}

type DbOrTx = Pick<typeof db, "insert" | "delete" | "select" | "update">;

async function upsertSyncState(
  userId: string,
  kind: AppleSyncKind,
  input: {
    readonly enabled: boolean;
    readonly selectedSourceIds: readonly string[];
    readonly itemCount: number;
    readonly lastSyncedAt: Date | null;
    readonly lastSyncedDevice?: {
      readonly deviceId: string | null;
      readonly deviceName: string | null;
    };
  },
  executor: DbOrTx = db,
) {
  const now = new Date();
  await executor
    .insert(appleDeviceSyncState)
    .values({
      id: randomUUID(),
      userId,
      kind,
      enabled: input.enabled,
      selectedSourceIds: [...input.selectedSourceIds],
      itemCount: input.itemCount,
      lastSyncedAt: input.lastSyncedAt,
      lastSyncDeviceId: input.lastSyncedDevice?.deviceId ?? null,
      lastSyncDeviceName: input.lastSyncedDevice?.deviceName ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [appleDeviceSyncState.userId, appleDeviceSyncState.kind],
      set: {
        enabled: input.enabled,
        selectedSourceIds: [...input.selectedSourceIds],
        itemCount: input.itemCount,
        lastSyncedAt: input.lastSyncedAt,
        lastSyncDeviceId: input.lastSyncedDevice?.deviceId ?? null,
        lastSyncDeviceName: input.lastSyncedDevice?.deviceName ?? null,
        updatedAt: now,
      },
    });
}

export async function replaceAppleCalendarSnapshot(
  userId: string,
  payload: z.infer<typeof appleCalendarSyncPayloadSchema>,
): Promise<{
  readonly synced: number;
  readonly lastSyncedAt: string;
  readonly pendingActions: readonly AppleDeviceActionDto[];
}> {
  const now = new Date();
  const dataKey = await getOrCreateUserDataKey(userId);
  const deduped = new Map<string, z.infer<typeof appleCalendarEventInputSchema>>();
  for (const ev of payload.events) {
    deduped.set(ev.externalId, ev);
  }

  const rows: (typeof appleCalendarEvent.$inferInsert)[] = [];
  for (const ev of deduped.values()) {
    const startAt = parseDateOrNull(ev.startAt);
    const endAt = parseDateOrNull(ev.endAt) ?? startAt;
    if (!startAt || !endAt) continue;
    rows.push({
      id: randomUUID(),
      userId,
      externalId: ev.externalId,
      calendarId: ev.calendarId,
      calendarTitle: ev.calendarTitle ?? null,
      title: encryptUserField(ev.title.trim() || "Untitled", dataKey),
      notes: encryptNullableUserField(ev.notes?.trim() || null, dataKey),
      location: encryptNullableUserField(ev.location?.trim() || null, dataKey),
      startAt,
      endAt,
      allDay: Boolean(ev.allDay),
      url: ev.url?.trim() || null,
      updatedAt: now,
    });
  }

  await db.transaction(async (tx) => {
    await tx.delete(appleCalendarEvent).where(eq(appleCalendarEvent.userId, userId));
    for (let i = 0; i < rows.length; i += 200) {
      await tx.insert(appleCalendarEvent).values(rows.slice(i, i + 200));
    }

    await upsertSyncState(
      userId,
      "calendar",
      {
        enabled: true,
        selectedSourceIds: payload.selectedSourceIds,
        itemCount: rows.length,
        lastSyncedAt: now,
        lastSyncedDevice: {
          deviceId: payload.device?.deviceId?.trim() || null,
          deviceName: payload.device?.deviceName?.trim() || null,
        },
      },
      tx,
    );
  });

  const pendingActions = await listPendingAppleDeviceActions(userId, [
    "create_calendar_event",
  ]);
  return {
    synced: rows.length,
    lastSyncedAt: now.toISOString(),
    pendingActions,
  };
}

export async function replaceAppleRemindersSnapshot(
  userId: string,
  payload: z.infer<typeof appleRemindersSyncPayloadSchema>,
): Promise<{
  readonly synced: number;
  readonly lastSyncedAt: string;
  readonly pendingActions: readonly AppleDeviceActionDto[];
}> {
  const now = new Date();
  const dataKey = await getOrCreateUserDataKey(userId);
  const deduped = new Map<string, z.infer<typeof appleReminderInputSchema>>();
  for (const item of payload.reminders) {
    deduped.set(item.externalId, item);
  }

  const rows: (typeof appleReminderItem.$inferInsert)[] = [];
  for (const item of deduped.values()) {
    rows.push({
      id: randomUUID(),
      userId,
      externalId: item.externalId,
      listId: item.listId,
      listTitle: item.listTitle ?? null,
      title: encryptUserField(item.title.trim() || "Untitled reminder", dataKey),
      notes: encryptNullableUserField(item.notes?.trim() || null, dataKey),
      dueAt: parseDateOrNull(item.dueAt),
      completed: Boolean(item.completed),
      priority: item.priority ?? 0,
      updatedAt: now,
    });
  }

  await db.transaction(async (tx) => {
    await tx.delete(appleReminderItem).where(eq(appleReminderItem.userId, userId));
    for (let i = 0; i < rows.length; i += 200) {
      await tx.insert(appleReminderItem).values(rows.slice(i, i + 200));
    }

    await upsertSyncState(
      userId,
      "reminders",
      {
        enabled: true,
        selectedSourceIds: payload.selectedSourceIds,
        itemCount: rows.length,
        lastSyncedAt: now,
        lastSyncedDevice: {
          deviceId: payload.device?.deviceId?.trim() || null,
          deviceName: payload.device?.deviceName?.trim() || null,
        },
      },
      tx,
    );
  });

  const pendingActions = await listPendingAppleDeviceActions(userId, [
    "create_reminder",
    "complete_reminder",
  ]);
  return {
    synced: rows.length,
    lastSyncedAt: now.toISOString(),
    pendingActions,
  };
}

export async function replaceAppleContactsSnapshot(
  userId: string,
  payload: z.infer<typeof appleContactsSyncPayloadSchema>,
): Promise<{
  readonly synced: number;
  readonly lastSyncedAt: string;
}> {
  const now = new Date();
  const dataKey = await getOrCreateUserDataKey(userId);
  const deduped = new Map<string, z.infer<typeof appleContactInputSchema>>();
  for (const c of payload.contacts) {
    deduped.set(c.externalId, c);
  }

  const rows: (typeof appleContactRecord.$inferInsert)[] = [];
  for (const c of deduped.values()) {
    rows.push({
      id: randomUUID(),
      userId,
      externalId: c.externalId,
      fullName: encryptUserField(c.fullName.trim(), dataKey),
      givenName: encryptNullableUserField(c.givenName?.trim() || null, dataKey),
      familyName: encryptNullableUserField(c.familyName?.trim() || null, dataKey),
      company: encryptNullableUserField(c.company?.trim() || null, dataKey),
      emails: encryptUserStringArray(
        c.emails.map((e) => e.trim()).filter(Boolean),
        dataKey,
      ),
      phones: encryptUserStringArray(
        c.phones.map((p) => p.trim()).filter(Boolean),
        dataKey,
      ),
      birthday: encryptNullableUserField(c.birthday?.trim() || null, dataKey),
      updatedAt: now,
    });
  }

  await db.transaction(async (tx) => {
    await tx.delete(appleContactRecord).where(eq(appleContactRecord.userId, userId));
    for (let i = 0; i < rows.length; i += 200) {
      await tx.insert(appleContactRecord).values(rows.slice(i, i + 200));
    }

    await upsertSyncState(
      userId,
      "contacts",
      {
        enabled: true,
        selectedSourceIds: [],
        itemCount: rows.length,
        lastSyncedAt: now,
        lastSyncedDevice: {
          deviceId: payload.device?.deviceId?.trim() || null,
          deviceName: payload.device?.deviceName?.trim() || null,
        },
      },
      tx,
    );
  });

  return {
    synced: rows.length,
    lastSyncedAt: now.toISOString(),
  };
}

export async function disconnectAppleSync(
  userId: string,
  kind: AppleSyncKind,
): Promise<void> {
  if (kind === "calendar") {
    await db
      .delete(appleCalendarEvent)
      .where(eq(appleCalendarEvent.userId, userId));
    await db
      .delete(appleDeviceAction)
      .where(
        and(
          eq(appleDeviceAction.userId, userId),
          eq(appleDeviceAction.kind, "create_calendar_event"),
          eq(appleDeviceAction.status, "pending"),
        ),
      );
  } else if (kind === "reminders") {
    await db
      .delete(appleReminderItem)
      .where(eq(appleReminderItem.userId, userId));
    await db
      .delete(appleDeviceAction)
      .where(
        and(
          eq(appleDeviceAction.userId, userId),
          inArray(appleDeviceAction.kind, [
            "create_reminder",
            "complete_reminder",
          ]),
          eq(appleDeviceAction.status, "pending"),
        ),
      );
  } else {
    await db
      .delete(appleContactRecord)
      .where(eq(appleContactRecord.userId, userId));
  }

  await upsertSyncState(userId, kind, {
    enabled: false,
    selectedSourceIds: [],
    itemCount: 0,
    lastSyncedAt: null,
    lastSyncedDevice: { deviceId: null, deviceName: null },
  });
}

export async function listSyncedAppleCalendarEvents(
  userId: string,
  input: {
    readonly timeMin?: string | null;
    readonly timeMax?: string | null;
    readonly query?: string | null;
    readonly calendarTitle?: string | null;
    readonly limit?: number | null;
  } = {},
) {
  const conditions = [eq(appleCalendarEvent.userId, userId)];
  const minDate = parseDateOrNull(input.timeMin);
  const maxDate = parseDateOrNull(input.timeMax);
  if (minDate) conditions.push(gte(appleCalendarEvent.endAt, minDate));
  if (maxDate) conditions.push(lte(appleCalendarEvent.startAt, maxDate));

  const maxRows = Math.min(Math.max(input.limit ?? 40, 1), 100);
  const [rows, dataKey] = await Promise.all([
    db
      .select()
      .from(appleCalendarEvent)
      .where(and(...conditions))
      .orderBy(asc(appleCalendarEvent.startAt))
      .limit(200),
    getUserDataKeyIfPresent(userId),
  ]);

  const decrypted = rows.map((row) => ({
    ...row,
    title: decryptUserField(row.title, dataKey),
    notes: decryptNullableUserField(row.notes, dataKey),
    location: decryptNullableUserField(row.location, dataKey),
  }));

  const q = input.query?.trim().toLowerCase() ?? "";
  const cal = input.calendarTitle?.trim().toLowerCase() ?? "";

  const filtered = decrypted.filter((row) => {
    if (cal && !(row.calendarTitle ?? "").toLowerCase().includes(cal)) {
      return false;
    }
    if (!q) return true;
    return (
      row.title.toLowerCase().includes(q) ||
      (row.notes ?? "").toLowerCase().includes(q) ||
      (row.location ?? "").toLowerCase().includes(q) ||
      (row.calendarTitle ?? "").toLowerCase().includes(q)
    );
  });

  return filtered.slice(0, maxRows).map((row) => ({
    id: row.externalId,
    calendarId: row.calendarId,
    calendarTitle: row.calendarTitle,
    title: row.title,
    notes: row.notes,
    location: row.location,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    allDay: row.allDay,
    url: row.url,
  }));
}

export async function listSyncedAppleReminders(
  userId: string,
  input: {
    readonly completed?: boolean | null;
    readonly listTitle?: string | null;
    readonly query?: string | null;
    readonly limit?: number | null;
  } = {},
) {
  const conditions = [eq(appleReminderItem.userId, userId)];
  if (typeof input.completed === "boolean") {
    conditions.push(eq(appleReminderItem.completed, input.completed));
  }

  const maxRows = Math.min(Math.max(input.limit ?? 50, 1), 150);
  const [rows, dataKey] = await Promise.all([
    db
      .select()
      .from(appleReminderItem)
      .where(and(...conditions))
      .orderBy(asc(appleReminderItem.completed), asc(appleReminderItem.dueAt))
      .limit(300),
    getUserDataKeyIfPresent(userId),
  ]);

  const decrypted = rows.map((row) => ({
    ...row,
    title: decryptUserField(row.title, dataKey),
    notes: decryptNullableUserField(row.notes, dataKey),
  }));

  const q = input.query?.trim().toLowerCase() ?? "";
  const list = input.listTitle?.trim().toLowerCase() ?? "";

  const filtered = decrypted.filter((row) => {
    if (list && !(row.listTitle ?? "").toLowerCase().includes(list)) {
      return false;
    }
    if (!q) return true;
    return (
      row.title.toLowerCase().includes(q) ||
      (row.notes ?? "").toLowerCase().includes(q) ||
      (row.listTitle ?? "").toLowerCase().includes(q)
    );
  });

  return filtered.slice(0, maxRows).map((row) => ({
    id: row.externalId,
    listId: row.listId,
    listTitle: row.listTitle,
    title: row.title,
    notes: row.notes,
    dueAt: row.dueAt?.toISOString() ?? null,
    completed: row.completed,
    priority: row.priority,
  }));
}

export async function searchSyncedAppleContacts(
  userId: string,
  input: {
    readonly query: string;
    readonly limit?: number | null;
  },
) {
  const q = input.query.trim().toLowerCase();
  const maxRows = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const [rows, dataKey] = await Promise.all([
    db
      .select()
      .from(appleContactRecord)
      .where(eq(appleContactRecord.userId, userId))
      .limit(2000),
    getUserDataKeyIfPresent(userId),
  ]);

  const decrypted = rows
    .map((row) => ({
      ...row,
      fullName: decryptUserField(row.fullName, dataKey),
      givenName: decryptNullableUserField(row.givenName, dataKey),
      familyName: decryptNullableUserField(row.familyName, dataKey),
      company: decryptNullableUserField(row.company, dataKey),
      emails: decryptUserStringArray(row.emails, dataKey),
      phones: decryptUserStringArray(row.phones, dataKey),
      birthday: decryptNullableUserField(row.birthday, dataKey),
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const matched = q
    ? decrypted.filter((row) => {
        if (row.fullName.toLowerCase().includes(q)) return true;
        if ((row.company ?? "").toLowerCase().includes(q)) return true;
        if (row.emails.some((email) => email.toLowerCase().includes(q))) {
          return true;
        }
        if (row.phones.some((phone) => phone.toLowerCase().includes(q))) {
          return true;
        }
        return false;
      })
    : decrypted;

  return matched.slice(0, maxRows).map((row) => ({
    id: row.externalId,
    fullName: row.fullName,
    givenName: row.givenName,
    familyName: row.familyName,
    company: row.company,
    emails: row.emails,
    phones: row.phones,
    birthday: row.birthday,
  }));
}

export async function enqueueAppleDeviceAction(
  userId: string,
  kind: AppleDeviceActionKind,
  payload: Record<string, unknown>,
): Promise<AppleDeviceActionDto> {
  const id = randomUUID();
  const now = new Date();
  await db.insert(appleDeviceAction).values({
    id,
    userId,
    kind,
    payload,
    status: "pending",
    createdAt: now,
  });
  return {
    id,
    kind,
    payload,
    createdAt: now.toISOString(),
  };
}

export async function listPendingAppleDeviceActions(
  userId: string,
  kinds?: readonly AppleDeviceActionKind[],
): Promise<readonly AppleDeviceActionDto[]> {
  const conditions = [
    eq(appleDeviceAction.userId, userId),
    eq(appleDeviceAction.status, "pending"),
  ];
  if (kinds && kinds.length > 0) {
    conditions.push(inArray(appleDeviceAction.kind, [...kinds]));
  }
  const rows = await db
    .select()
    .from(appleDeviceAction)
    .where(and(...conditions))
    .orderBy(asc(appleDeviceAction.createdAt))
    .limit(50);

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    payload: row.payload,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function ackAppleDeviceAction(
  userId: string,
  actionId: string,
  input: { readonly status: "applied" | "failed"; readonly error?: string | null },
): Promise<boolean> {
  const now = new Date();
  const updated = await db
    .update(appleDeviceAction)
    .set({
      status: input.status,
      error: input.error?.trim() || null,
      appliedAt: now,
    })
    .where(
      and(
        eq(appleDeviceAction.id, actionId),
        eq(appleDeviceAction.userId, userId),
      ),
    )
    .returning({ id: appleDeviceAction.id });
  return updated.length > 0;
}

export async function getAppleSyncSourceState(
  userId: string,
  kind: AppleSyncKind,
) {
  const rows = await db
    .select()
    .from(appleDeviceSyncState)
    .where(
      and(
        eq(appleDeviceSyncState.userId, userId),
        eq(appleDeviceSyncState.kind, kind),
      ),
    )
    .orderBy(desc(appleDeviceSyncState.updatedAt))
    .limit(1);
  return rows[0] ?? null;
}
