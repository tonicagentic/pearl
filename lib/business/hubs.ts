import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import { db as appDb } from "@/lib/db/client";
import { chat } from "@/lib/db/schema";
import {
  financeAccounts,
  financeBusinessComplianceAccounts,
  financeBusinessContactForms,
  financeBusinessDocuments,
  financeBusinessDomains,
  financeBusinessEmailMailboxes,
  financeBusinessForeignRegistrations,
  financeBusinessHubLinks,
  financeBusinessObligations,
  financeBusinessSetupItems,
  financeEntities,
  financeStakes,
  getDb,
  getUserId,
} from "@/lib/finance/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secrets";
import {
  DEFAULT_BUSINESS_SETUP_ITEMS,
  suggestedObligationsForState,
} from "@/lib/business/obligation-templates";

type EntityRow = typeof financeEntities.$inferSelect;

export type BusinessHubListItem = {
  readonly id: string;
  readonly name: string;
  readonly taxClass: string;
  readonly formationState: string | null;
  readonly checklistPercent: number;
  readonly memberCount: number;
  readonly nextObligationDue: string | null;
};

function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "business";
}

export async function createBusinessEntity(input: {
  name: string;
  taxClass: string;
  notes?: string | null;
  legalName?: string | null;
  dba?: string | null;
  formationState?: string | null;
  formationDate?: string | null;
  lifecycleStatus?: string;
  instructions?: string | null;
  stateRegistrationNumber?: string | null;
  einLast4?: string | null;
  ownerId?: string | null;
  percent?: number;
}) {
  const db = getDb();
  const userId = getUserId();
  const [entity] = await db.insert(financeEntities).values({
    userId,
    name: input.name.trim(),
    slug: slugify(input.name),
    taxClass: input.taxClass.trim(),
    notes: input.notes?.trim() || null,
    legalName: input.legalName?.trim() || null,
    dba: input.dba?.trim() || null,
    formationState: input.formationState?.trim().toUpperCase() || null,
    formationDate: input.formationDate?.trim() || null,
    lifecycleStatus: input.lifecycleStatus?.trim() || "forming",
    instructions: input.instructions?.trim() || null,
    stateRegistrationNumber: input.stateRegistrationNumber?.trim() || null,
    einLast4: input.einLast4?.trim() || null,
    isHubPrimary: true,
  }).returning({ id: financeEntities.id, formationState: financeEntities.formationState });
  if (!entity) throw new Error("Could not create business entity.");
  if (input.ownerId?.trim()) {
    await db.insert(financeStakes).values({
      userId,
      ownerEntityId: input.ownerId.trim(),
      ownedEntityId: entity.id,
      percent: input.percent ?? 100,
    });
  }
  await seedBusinessDefaultsForEntity(entity.id, entity.formationState);
  return entity.id;
}

export async function seedBusinessDefaultsForEntity(
  entityId: string,
  formationState: string | null | undefined,
): Promise<void> {
  const userId = getUserId();
  const db = getDb();
  const existing = await db
    .select({ id: financeBusinessSetupItems.id })
    .from(financeBusinessSetupItems)
    .where(
      and(
        eq(financeBusinessSetupItems.userId, userId),
        eq(financeBusinessSetupItems.entityId, entityId),
      ),
    )
    .limit(1);
  if (existing.length === 0) {
    await db.insert(financeBusinessSetupItems).values(
      DEFAULT_BUSINESS_SETUP_ITEMS.map((row) => ({
        userId,
        entityId,
        category: row.category,
        key: row.key,
        title: row.title,
        description: row.description ?? null,
        sortIndex: row.sortIndex,
      })),
    );
  }

  const hasObligation = await db
    .select({ id: financeBusinessObligations.id })
    .from(financeBusinessObligations)
    .where(
      and(
        eq(financeBusinessObligations.userId, userId),
        eq(financeBusinessObligations.entityId, entityId),
      ),
    )
    .limit(1);
  if (hasObligation.length === 0) {
    const suggested = suggestedObligationsForState(formationState);
    if (suggested.length > 0) {
      await db.insert(financeBusinessObligations).values(
        suggested.map((row) => ({
          userId,
          entityId,
          kind: row.kind,
          title: row.title,
          description: row.description ?? null,
          dueDate: row.due,
          recurrence: row.recurrence,
          jurisdiction: row.jurisdiction,
          source: "template",
        })),
      );
    }
  }
}

async function resolveHubMembers(hubEntityId: string): Promise<readonly string[]> {
  const userId = getUserId();
  const db = getDb();
  const [stakes, manual] = await Promise.all([
    db
      .select({ memberEntityId: financeStakes.ownedEntityId })
      .from(financeStakes)
      .where(
        and(
          eq(financeStakes.userId, userId),
          eq(financeStakes.ownerEntityId, hubEntityId),
          isNull(financeStakes.validTo),
        ),
      ),
    db
      .select({ memberEntityId: financeBusinessHubLinks.memberEntityId })
      .from(financeBusinessHubLinks)
      .where(
        and(
          eq(financeBusinessHubLinks.userId, userId),
          eq(financeBusinessHubLinks.hubEntityId, hubEntityId),
        ),
      ),
  ]);
  return [...new Set([hubEntityId, ...stakes.map((r) => r.memberEntityId), ...manual.map((r) => r.memberEntityId)])];
}

export async function listBusinessHubs(): Promise<readonly BusinessHubListItem[]> {
  const userId = getUserId();
  const db = getDb();
  const [entities, stakeRows] = await Promise.all([
    db.select().from(financeEntities).where(eq(financeEntities.userId, userId)).orderBy(asc(financeEntities.name)),
    db.select({
      ownerEntityId: financeStakes.ownerEntityId,
      ownedEntityId: financeStakes.ownedEntityId,
    }).from(financeStakes).where(and(eq(financeStakes.userId, userId), isNull(financeStakes.validTo))),
  ]);
  const ownedBy = new Map<string, string[]>();
  for (const row of stakeRows) {
    const list = ownedBy.get(row.ownedEntityId) ?? [];
    list.push(row.ownerEntityId);
    ownedBy.set(row.ownedEntityId, list);
  }

  const roots = entities.filter((entity) => {
    if (entity.isHubPrimary) return true;
    const owners = ownedBy.get(entity.id) ?? [];
    return owners.length === 0;
  });
  const rootIds = roots.map((row) => row.id);
  const [setupRows, obligationRows] = await Promise.all([
    rootIds.length === 0
      ? []
      : db.select({
        entityId: financeBusinessSetupItems.entityId,
        status: financeBusinessSetupItems.status,
      }).from(financeBusinessSetupItems).where(and(
        eq(financeBusinessSetupItems.userId, userId),
        inArray(financeBusinessSetupItems.entityId, rootIds),
      )),
    rootIds.length === 0
      ? []
      : db.select({
        entityId: financeBusinessObligations.entityId,
        dueDate: financeBusinessObligations.dueDate,
      }).from(financeBusinessObligations).where(and(
        eq(financeBusinessObligations.userId, userId),
        inArray(financeBusinessObligations.entityId, rootIds),
        inArray(financeBusinessObligations.status, ["upcoming", "overdue"]),
      )).orderBy(asc(financeBusinessObligations.dueDate)),
  ]);

  const checklistByEntity = new Map<string, { done: number; total: number }>();
  for (const row of setupRows) {
    const next = checklistByEntity.get(row.entityId) ?? { done: 0, total: 0 };
    next.total += 1;
    if (row.status === "done") next.done += 1;
    checklistByEntity.set(row.entityId, next);
  }
  const nextDueByEntity = new Map<string, string>();
  for (const row of obligationRows) {
    if (!nextDueByEntity.has(row.entityId)) nextDueByEntity.set(row.entityId, row.dueDate);
  }
  const memberCountByHub = new Map<string, number>();
  for (const row of stakeRows) {
    memberCountByHub.set(row.ownerEntityId, (memberCountByHub.get(row.ownerEntityId) ?? 0) + 1);
  }

  return roots.map((entity) => {
    const checklist = checklistByEntity.get(entity.id);
    return {
      id: entity.id,
      name: entity.name,
      taxClass: entity.taxClass,
      formationState: entity.formationState,
      checklistPercent: checklist?.total
        ? Math.round((checklist.done / checklist.total) * 100)
        : 0,
      memberCount: memberCountByHub.get(entity.id) ?? 0,
      nextObligationDue: nextDueByEntity.get(entity.id) ?? null,
    };
  });
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function loadBusinessHub(hubEntityId: string) {
  const userId = getUserId();
  const db = getDb();
  const [primary] = await db
    .select()
    .from(financeEntities)
    .where(and(eq(financeEntities.userId, userId), eq(financeEntities.id, hubEntityId)))
    .limit(1);
  if (!primary) return null;

  const memberIds = await resolveHubMembers(hubEntityId);
  const [members, setupItems, foreignRegistrations, obligations, domains, mailboxes, contactForms, complianceAccounts, documents, accounts, chats] =
    await Promise.all([
      db.select().from(financeEntities).where(and(eq(financeEntities.userId, userId), inArray(financeEntities.id, [...memberIds]))).orderBy(asc(financeEntities.name)),
      db.select().from(financeBusinessSetupItems).where(and(eq(financeBusinessSetupItems.userId, userId), inArray(financeBusinessSetupItems.entityId, [...memberIds]))).orderBy(asc(financeBusinessSetupItems.category), asc(financeBusinessSetupItems.sortIndex)),
      db.select().from(financeBusinessForeignRegistrations).where(and(eq(financeBusinessForeignRegistrations.userId, userId), eq(financeBusinessForeignRegistrations.entityId, hubEntityId))).orderBy(asc(financeBusinessForeignRegistrations.jurisdiction)),
      db.select().from(financeBusinessObligations).where(and(eq(financeBusinessObligations.userId, userId), inArray(financeBusinessObligations.entityId, [...memberIds]))).orderBy(asc(financeBusinessObligations.dueDate)),
      db.select().from(financeBusinessDomains).where(and(eq(financeBusinessDomains.userId, userId), eq(financeBusinessDomains.hubEntityId, hubEntityId))).orderBy(asc(financeBusinessDomains.hostname)),
      db.select().from(financeBusinessEmailMailboxes).where(and(eq(financeBusinessEmailMailboxes.userId, userId), eq(financeBusinessEmailMailboxes.hubEntityId, hubEntityId))).orderBy(asc(financeBusinessEmailMailboxes.address)),
      db.select().from(financeBusinessContactForms).where(and(eq(financeBusinessContactForms.userId, userId), eq(financeBusinessContactForms.hubEntityId, hubEntityId))).orderBy(asc(financeBusinessContactForms.name)),
      db.select().from(financeBusinessComplianceAccounts).where(and(eq(financeBusinessComplianceAccounts.userId, userId), eq(financeBusinessComplianceAccounts.hubEntityId, hubEntityId))).orderBy(asc(financeBusinessComplianceAccounts.label)),
      db.select().from(financeBusinessDocuments).where(and(eq(financeBusinessDocuments.userId, userId), inArray(financeBusinessDocuments.entityId, [...memberIds]))).orderBy(desc(financeBusinessDocuments.updatedAt)),
      db.select({
        id: financeAccounts.id,
        entityId: financeAccounts.entityId,
        name: financeAccounts.name,
        type: financeAccounts.type,
        balance: financeAccounts.balance,
        currency: financeAccounts.currency,
      }).from(financeAccounts).where(and(eq(financeAccounts.userId, userId), inArray(financeAccounts.entityId, [...memberIds]), eq(financeAccounts.isActive, true))).orderBy(asc(financeAccounts.name)),
      appDb.select({
        id: chat.id,
        title: chat.title,
        updatedAt: chat.updatedAt,
      }).from(chat).where(and(eq(chat.userId, userId), eq(chat.businessEntityId, hubEntityId))).orderBy(desc(chat.updatedAt)),
    ]);

  return {
    primary,
    members,
    setupItems,
    foreignRegistrations,
    obligations: obligations.map((row) => ({
      ...row,
      dueDate: row.dueDate,
      filedAt: toIso(row.filedAt),
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
    })),
    domains,
    mailboxes,
    contactForms,
    complianceAccounts: complianceAccounts.map((row) => ({
      ...row,
      hasUsername: Boolean(row.usernameEnc),
      hasPassword: Boolean(row.passwordEnc),
      username: row.usernameEnc ? decryptSecret(row.usernameEnc) : null,
      password: row.passwordEnc ? decryptSecret(row.passwordEnc) : null,
    })),
    documents,
    accounts,
    chats: chats.map((row) => ({
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

export async function updateBusinessProfile(
  hubEntityId: string,
  input: Partial<Pick<EntityRow, "name" | "taxClass" | "notes" | "legalName" | "dba" | "formationState" | "instructions" | "stateRegistrationNumber" | "einLast4">> & {
    formationDate?: string | null;
    lifecycleStatus?: string;
  },
) {
  const db = getDb();
  const userId = getUserId();
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.taxClass !== undefined) data.taxClass = input.taxClass.trim();
  if (input.notes !== undefined) data.notes = input.notes?.trim() || null;
  if (input.legalName !== undefined) data.legalName = input.legalName?.trim() || null;
  if (input.dba !== undefined) data.dba = input.dba?.trim() || null;
  if (input.formationState !== undefined) data.formationState = input.formationState?.trim().toUpperCase() || null;
  if (input.instructions !== undefined) data.instructions = input.instructions?.trim() || null;
  if (input.stateRegistrationNumber !== undefined) data.stateRegistrationNumber = input.stateRegistrationNumber?.trim() || null;
  if (input.einLast4 !== undefined) data.einLast4 = input.einLast4?.trim() || null;
  if (input.lifecycleStatus !== undefined) data.lifecycleStatus = input.lifecycleStatus.trim();
  if (input.formationDate !== undefined) data.formationDate = input.formationDate || null;
  data.updatedAt = new Date();
  const [row] = await db.update(financeEntities)
    .set(data)
    .where(and(eq(financeEntities.userId, userId), eq(financeEntities.id, hubEntityId)))
    .returning({ id: financeEntities.id, formationState: financeEntities.formationState });
  if (!row) return null;
  if (input.formationState !== undefined) {
    await seedBusinessDefaultsForEntity(hubEntityId, row.formationState);
  }
  return row.id;
}

export async function upsertBusinessResource(
  hubEntityId: string,
  resource: "setup_item" | "obligation" | "foreign_registration" | "domain" | "mailbox" | "contact_form" | "compliance_account" | "document",
  payload: Record<string, unknown>,
) {
  const db = getDb();
  const userId = getUserId();
  if (resource === "setup_item") {
    const id = String(payload.id ?? "");
    const [row] = await db.update(financeBusinessSetupItems).set({
      status: String(payload.status ?? "not_started"),
      notes: typeof payload.notes === "string" ? payload.notes : null,
      completedAt: payload.status === "done" ? new Date() : null,
      updatedAt: new Date(),
    }).where(and(eq(financeBusinessSetupItems.userId, userId), eq(financeBusinessSetupItems.id, id))).returning({ id: financeBusinessSetupItems.id });
    return row ?? null;
  }
  if (resource === "obligation") {
    const id = typeof payload.id === "string" ? payload.id : "";
    if (id) {
      const [row] = await db.update(financeBusinessObligations).set({
        status: String(payload.status ?? "upcoming"),
        title: String(payload.title ?? ""),
        kind: String(payload.kind ?? "other"),
        jurisdiction: String(payload.jurisdiction ?? "US"),
        dueDate: String(payload.dueDate ?? ""),
        recurrence: String(payload.recurrence ?? "one_time"),
        notes: typeof payload.notes === "string" ? payload.notes : null,
        filedAt: payload.status === "filed" ? new Date() : null,
        proofDocumentId: typeof payload.proofDocumentId === "string" ? payload.proofDocumentId : null,
        linkedIssueId: typeof payload.linkedIssueId === "string" ? payload.linkedIssueId : null,
        updatedAt: new Date(),
      }).where(and(eq(financeBusinessObligations.userId, userId), eq(financeBusinessObligations.id, id))).returning({ id: financeBusinessObligations.id });
      return row ?? null;
    }
    const [row] = await db.insert(financeBusinessObligations).values({
      userId,
      entityId: String(payload.entityId ?? hubEntityId),
      kind: String(payload.kind ?? "other"),
      title: String(payload.title ?? "Untitled obligation"),
      description: typeof payload.description === "string" ? payload.description : null,
      dueDate: String(payload.dueDate ?? new Date().toISOString().slice(0, 10)),
      recurrence: String(payload.recurrence ?? "one_time"),
      jurisdiction: String(payload.jurisdiction ?? "US"),
      source: "manual",
    }).returning({ id: financeBusinessObligations.id });
    return row ?? null;
  }
  const id = typeof payload.id === "string" ? payload.id : "";
  if (resource === "foreign_registration") {
    if (id) {
      const [row] = await db.update(financeBusinessForeignRegistrations).set({
        jurisdiction: String(payload.jurisdiction ?? "US"),
        registrationNumber: typeof payload.registrationNumber === "string" ? payload.registrationNumber : null,
        registeredAgent: typeof payload.registeredAgent === "string" ? payload.registeredAgent : null,
        status: String(payload.status ?? "active"),
        effectiveDate: typeof payload.effectiveDate === "string" ? payload.effectiveDate : null,
        notes: typeof payload.notes === "string" ? payload.notes : null,
        updatedAt: new Date(),
      }).where(and(eq(financeBusinessForeignRegistrations.userId, userId), eq(financeBusinessForeignRegistrations.id, id))).returning({ id: financeBusinessForeignRegistrations.id });
      return row ?? null;
    }
    const [row] = await db.insert(financeBusinessForeignRegistrations).values({
      userId,
      entityId: String(payload.entityId ?? hubEntityId),
      jurisdiction: String(payload.jurisdiction ?? "US"),
      registrationNumber: typeof payload.registrationNumber === "string" ? payload.registrationNumber : null,
      registeredAgent: typeof payload.registeredAgent === "string" ? payload.registeredAgent : null,
      status: String(payload.status ?? "active"),
      effectiveDate: typeof payload.effectiveDate === "string" ? payload.effectiveDate : null,
      notes: typeof payload.notes === "string" ? payload.notes : null,
    }).returning({ id: financeBusinessForeignRegistrations.id });
    return row ?? null;
  }

  if (resource === "domain") {
    if (id) {
      const [row] = await db.update(financeBusinessDomains).set({
        entityId: typeof payload.entityId === "string" ? payload.entityId : null,
        hostname: String(payload.hostname ?? ""),
        registrar: typeof payload.registrar === "string" ? payload.registrar : null,
        expiresOn: typeof payload.expiresOn === "string" ? payload.expiresOn : null,
        dnsHost: typeof payload.dnsHost === "string" ? payload.dnsHost : null,
        status: String(payload.status ?? "active"),
        notes: typeof payload.notes === "string" ? payload.notes : null,
        isPrimary: payload.isPrimary === true,
        updatedAt: new Date(),
      }).where(and(eq(financeBusinessDomains.userId, userId), eq(financeBusinessDomains.id, id))).returning({ id: financeBusinessDomains.id });
      return row ?? null;
    }
    const [row] = await db.insert(financeBusinessDomains).values({
      userId,
      entityId: typeof payload.entityId === "string" ? payload.entityId : null,
      hubEntityId,
      hostname: String(payload.hostname ?? ""),
      registrar: typeof payload.registrar === "string" ? payload.registrar : null,
      expiresOn: typeof payload.expiresOn === "string" ? payload.expiresOn : null,
      dnsHost: typeof payload.dnsHost === "string" ? payload.dnsHost : null,
      status: String(payload.status ?? "active"),
      notes: typeof payload.notes === "string" ? payload.notes : null,
      isPrimary: payload.isPrimary === true,
    }).returning({ id: financeBusinessDomains.id });
    return row ?? null;
  }

  if (resource === "mailbox") {
    if (id) {
      const [row] = await db.update(financeBusinessEmailMailboxes).set({
        entityId: typeof payload.entityId === "string" ? payload.entityId : null,
        linkedDomainId: typeof payload.linkedDomainId === "string" ? payload.linkedDomainId : null,
        address: String(payload.address ?? ""),
        provider: typeof payload.provider === "string" ? payload.provider : null,
        status: String(payload.status ?? "active"),
        notes: typeof payload.notes === "string" ? payload.notes : null,
        updatedAt: new Date(),
      }).where(and(eq(financeBusinessEmailMailboxes.userId, userId), eq(financeBusinessEmailMailboxes.id, id))).returning({ id: financeBusinessEmailMailboxes.id });
      return row ?? null;
    }
    const [row] = await db.insert(financeBusinessEmailMailboxes).values({
      userId,
      entityId: typeof payload.entityId === "string" ? payload.entityId : null,
      hubEntityId,
      linkedDomainId: typeof payload.linkedDomainId === "string" ? payload.linkedDomainId : null,
      address: String(payload.address ?? ""),
      provider: typeof payload.provider === "string" ? payload.provider : null,
      status: String(payload.status ?? "active"),
      notes: typeof payload.notes === "string" ? payload.notes : null,
    }).returning({ id: financeBusinessEmailMailboxes.id });
    return row ?? null;
  }

  if (resource === "contact_form") {
    if (id) {
      const [row] = await db.update(financeBusinessContactForms).set({
        entityId: typeof payload.entityId === "string" ? payload.entityId : null,
        name: String(payload.name ?? ""),
        pageUrl: typeof payload.pageUrl === "string" ? payload.pageUrl : null,
        embedUrl: typeof payload.embedUrl === "string" ? payload.embedUrl : null,
        provider: typeof payload.provider === "string" ? payload.provider : null,
        status: String(payload.status ?? "active"),
        notes: typeof payload.notes === "string" ? payload.notes : null,
        updatedAt: new Date(),
      }).where(and(eq(financeBusinessContactForms.userId, userId), eq(financeBusinessContactForms.id, id))).returning({ id: financeBusinessContactForms.id });
      return row ?? null;
    }
    const [row] = await db.insert(financeBusinessContactForms).values({
      userId,
      entityId: typeof payload.entityId === "string" ? payload.entityId : null,
      hubEntityId,
      name: String(payload.name ?? ""),
      pageUrl: typeof payload.pageUrl === "string" ? payload.pageUrl : null,
      embedUrl: typeof payload.embedUrl === "string" ? payload.embedUrl : null,
      provider: typeof payload.provider === "string" ? payload.provider : null,
      status: String(payload.status ?? "active"),
      notes: typeof payload.notes === "string" ? payload.notes : null,
    }).returning({ id: financeBusinessContactForms.id });
    return row ?? null;
  }

  if (resource === "compliance_account") {
    const usernameEnc =
      typeof payload.username === "string" && payload.username.trim()
        ? encryptSecret(payload.username).ciphertext
        : null;
    const passwordEnc =
      typeof payload.password === "string" && payload.password.trim()
        ? encryptSecret(payload.password).ciphertext
        : null;
    if (id) {
      const [row] = await db.update(financeBusinessComplianceAccounts).set({
        entityId: typeof payload.entityId === "string" ? payload.entityId : null,
        jurisdiction: typeof payload.jurisdiction === "string" ? payload.jurisdiction : null,
        kind: String(payload.kind ?? "other"),
        label: String(payload.label ?? ""),
        portalUrl: typeof payload.portalUrl === "string" ? payload.portalUrl : null,
        usernameEnc: usernameEnc ?? undefined,
        passwordEnc: passwordEnc ?? undefined,
        totpNotesEnc: typeof payload.totpNotesEnc === "string" ? payload.totpNotesEnc : null,
        notes: typeof payload.notes === "string" ? payload.notes : null,
        updatedAt: new Date(),
      }).where(and(eq(financeBusinessComplianceAccounts.userId, userId), eq(financeBusinessComplianceAccounts.id, id))).returning({ id: financeBusinessComplianceAccounts.id });
      return row ?? null;
    }
    const [row] = await db.insert(financeBusinessComplianceAccounts).values({
      userId,
      entityId: typeof payload.entityId === "string" ? payload.entityId : null,
      hubEntityId,
      jurisdiction: typeof payload.jurisdiction === "string" ? payload.jurisdiction : null,
      kind: String(payload.kind ?? "other"),
      label: String(payload.label ?? ""),
      portalUrl: typeof payload.portalUrl === "string" ? payload.portalUrl : null,
      usernameEnc: usernameEnc ?? null,
      passwordEnc: passwordEnc ?? null,
      totpNotesEnc: typeof payload.totpNotesEnc === "string" ? payload.totpNotesEnc : null,
      notes: typeof payload.notes === "string" ? payload.notes : null,
    }).returning({ id: financeBusinessComplianceAccounts.id });
    return row ?? null;
  }

  if (resource === "document") {
    if (id) {
      const [row] = await db.update(financeBusinessDocuments).set({
        entityId: typeof payload.entityId === "string" ? payload.entityId : null,
        title: String(payload.title ?? ""),
        pathname: String(payload.pathname ?? ""),
        contentType: typeof payload.contentType === "string" ? payload.contentType : null,
        sensitivity: String(payload.sensitivity ?? "standard"),
        tags: Array.isArray(payload.tags) ? payload.tags.map((v) => String(v)) : [],
        updatedAt: new Date(),
      }).where(and(eq(financeBusinessDocuments.userId, userId), eq(financeBusinessDocuments.id, id))).returning({ id: financeBusinessDocuments.id });
      return row ?? null;
    }
    const [row] = await db.insert(financeBusinessDocuments).values({
      userId,
      entityId: typeof payload.entityId === "string" ? payload.entityId : null,
      title: String(payload.title ?? ""),
      pathname: String(payload.pathname ?? ""),
      contentType: typeof payload.contentType === "string" ? payload.contentType : null,
      sensitivity: String(payload.sensitivity ?? "standard"),
      tags: Array.isArray(payload.tags) ? payload.tags.map((v) => String(v)) : [],
    }).returning({ id: financeBusinessDocuments.id });
    return row ?? null;
  }

  return null;
}

export async function deleteBusinessResource(
  resource: "obligation" | "foreign_registration" | "domain" | "mailbox" | "contact_form" | "compliance_account" | "document",
  id: string,
) {
  const db = getDb();
  const userId = getUserId();
  const map = {
    obligation: financeBusinessObligations,
    foreign_registration: financeBusinessForeignRegistrations,
    domain: financeBusinessDomains,
    mailbox: financeBusinessEmailMailboxes,
    contact_form: financeBusinessContactForms,
    compliance_account: financeBusinessComplianceAccounts,
    document: financeBusinessDocuments,
  } as const;
  const table = map[resource];
  const [row] = await db
    .delete(table)
    .where(and(eq(table.userId, userId), eq(table.id, id)))
    .returning({ id: table.id });
  return row ?? null;
}

export async function linkBusinessMembers(
  hubEntityId: string,
  memberEntityId: string,
  role: string,
  notes?: string | null,
) {
  const db = getDb();
  const userId = getUserId();
  const [row] = await db.insert(financeBusinessHubLinks).values({
    userId,
    hubEntityId,
    memberEntityId,
    role,
    notes: notes ?? null,
  }).onConflictDoUpdate({
    target: [financeBusinessHubLinks.userId, financeBusinessHubLinks.hubEntityId, financeBusinessHubLinks.memberEntityId],
    set: { role, notes: notes ?? null, updatedAt: new Date() },
  }).returning({ id: financeBusinessHubLinks.id });
  return row ?? null;
}
