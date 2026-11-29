import { prisma } from "@/lib/finance/prisma";
import { merchantKey } from "@/lib/finance/merchant-categorize";
import type { BankRuleMatchType } from "@/lib/finance/classify-match";

const MATCH_TYPES = new Set<BankRuleMatchType>([
  "contains",
  "starts_with",
  "exact",
]);

function normalizeMatchType(value: string | undefined): BankRuleMatchType {
  const v = (value ?? "contains").trim() as BankRuleMatchType;
  return MATCH_TYPES.has(v) ? v : "contains";
}

function normalizeKind(value: string | undefined): "person" | "org" {
  return value?.trim() === "person" ? "person" : "org";
}

export async function buildContactsPayload() {
  const contacts = await prisma.contact.findMany({
    orderBy: [{ name: "asc" }],
  });
  return {
    contacts: contacts.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      notes: c.notes,
    })),
  };
}

export type CreateContactInput = {
  name: string;
  kind?: string;
  notes?: string | null;
};

export async function createContact(input: CreateContactInput) {
  const name = input.name.trim();
  if (!name) throw new Error("name is required");
  const row = await prisma.contact.create({
    data: {
      name,
      kind: normalizeKind(input.kind),
      notes: input.notes?.trim() || null,
    },
    select: { id: true },
  });
  return row;
}

export type PatchContactInput = {
  name?: string;
  kind?: string;
  notes?: string | null;
};

export async function patchContact(id: string, input: PatchContactInput) {
  const data: {
    name?: string;
    kind?: string;
    notes?: string | null;
  } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("name is required");
    data.name = name;
  }
  if (input.kind !== undefined) data.kind = normalizeKind(input.kind);
  if (input.notes !== undefined) data.notes = input.notes?.trim() || null;
  await prisma.contact.update({ where: { id }, data });
}

export async function deleteContact(id: string) {
  await prisma.contact.delete({ where: { id } });
}

export async function buildMerchantsPayload() {
  const merchants = await prisma.merchant.findMany({
    orderBy: [{ name: "asc" }],
    include: {
      keys: { select: { id: true, key: true } },
      defaultContact: { select: { id: true, name: true } },
      defaultCategory: { select: { id: true, name: true, slug: true } },
    },
  });
  return {
    merchants: merchants.map((m) => ({
      id: m.id,
      name: m.name,
      defaultContactId: m.defaultContactId,
      defaultContact: m.defaultContact
        ? { id: m.defaultContact.id, name: m.defaultContact.name }
        : null,
      defaultCategoryId: m.defaultCategoryId,
      defaultCategory: m.defaultCategory
        ? {
            id: m.defaultCategory.id,
            name: m.defaultCategory.name,
            slug: m.defaultCategory.slug,
          }
        : null,
      keys: m.keys.map((k) => ({ id: k.id, key: k.key })),
    })),
  };
}

export type CreateMerchantInput = {
  name: string;
  defaultContactId?: string | null;
  defaultCategoryId?: string | null;
  keys?: string[];
};

export async function createMerchant(input: CreateMerchantInput) {
  const name = input.name.trim();
  if (!name) throw new Error("name is required");
  const merchant = await prisma.merchant.create({
    data: {
      name,
      defaultContactId: input.defaultContactId?.trim() || null,
      defaultCategoryId: input.defaultCategoryId?.trim() || null,
    },
    select: { id: true },
  });
  const rawKeys = input.keys?.map((k) => k.trim()).filter(Boolean) ?? [];
  const keys = [...new Set(rawKeys.map((k) => merchantKey(k) || k.toLowerCase()))];
  for (const key of keys) {
    await prisma.merchantKey.create({
      data: { merchantId: merchant.id, key },
    });
  }
  return merchant;
}

export type PatchMerchantInput = {
  name?: string;
  defaultContactId?: string | null;
  defaultCategoryId?: string | null;
  keys?: string[];
};

export async function patchMerchant(id: string, input: PatchMerchantInput) {
  const data: {
    name?: string;
    defaultContactId?: string | null;
    defaultCategoryId?: string | null;
  } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("name is required");
    data.name = name;
  }
  if (input.defaultContactId !== undefined) {
    data.defaultContactId = input.defaultContactId?.trim() || null;
  }
  if (input.defaultCategoryId !== undefined) {
    data.defaultCategoryId = input.defaultCategoryId?.trim() || null;
  }
  if (Object.keys(data).length > 0) {
    await prisma.merchant.update({ where: { id }, data });
  }
  if (input.keys !== undefined) {
    await prisma.merchantKey.deleteMany({ where: { merchantId: id } });
    const keys = [
      ...new Set(
        input.keys
          .map((k) => k.trim())
          .filter(Boolean)
          .map((k) => merchantKey(k) || k.toLowerCase()),
      ),
    ];
    for (const key of keys) {
      await prisma.merchantKey.create({
        data: { merchantId: id, key },
      });
    }
  }
}

export async function deleteMerchant(id: string) {
  await prisma.merchant.delete({ where: { id } });
}

export async function buildBankRulesPayload() {
  const rules = await prisma.bankRule.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      merchant: { select: { id: true, name: true } },
      contact: { select: { id: true, name: true } },
      category: { select: { id: true, name: true, slug: true } },
    },
  });
  return {
    rules: rules.map((r) => ({
      id: r.id,
      name: r.name,
      matchType: r.matchType,
      pattern: r.pattern,
      merchantId: r.merchantId,
      merchant: r.merchant
        ? { id: r.merchant.id, name: r.merchant.name }
        : null,
      contactId: r.contactId,
      contact: r.contact ? { id: r.contact.id, name: r.contact.name } : null,
      categoryId: r.categoryId,
      category: r.category
        ? {
            id: r.category.id,
            name: r.category.name,
            slug: r.category.slug,
          }
        : null,
      why: r.why,
      enabled: r.enabled,
      sortOrder: r.sortOrder,
    })),
  };
}

export type CreateBankRuleInput = {
  name: string;
  matchType?: string;
  pattern: string;
  merchantId?: string | null;
  contactId?: string | null;
  categoryId?: string | null;
  why?: string | null;
  enabled?: boolean;
  sortOrder?: number;
};

export async function createBankRule(input: CreateBankRuleInput) {
  const name = input.name.trim();
  const pattern = input.pattern.trim();
  if (!name || !pattern) throw new Error("name and pattern are required");
  const maxSort = await prisma.bankRule.findMany({
    select: { sortOrder: true },
    orderBy: [{ sortOrder: "desc" }],
    take: 1,
  });
  const nextSort =
    input.sortOrder ??
    ((maxSort[0]?.sortOrder ?? -1) + 1);
  const row = await prisma.bankRule.create({
    data: {
      name,
      matchType: normalizeMatchType(input.matchType),
      pattern,
      merchantId: input.merchantId?.trim() || null,
      contactId: input.contactId?.trim() || null,
      categoryId: input.categoryId?.trim() || null,
      why: input.why?.trim() || null,
      enabled: input.enabled !== false,
      sortOrder: nextSort,
    },
    select: { id: true },
  });
  return row;
}

export type PatchBankRuleInput = {
  name?: string;
  matchType?: string;
  pattern?: string;
  merchantId?: string | null;
  contactId?: string | null;
  categoryId?: string | null;
  why?: string | null;
  enabled?: boolean;
  sortOrder?: number;
};

export async function patchBankRule(id: string, input: PatchBankRuleInput) {
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("name is required");
    data.name = name;
  }
  if (input.matchType !== undefined) {
    data.matchType = normalizeMatchType(input.matchType);
  }
  if (input.pattern !== undefined) {
    const pattern = input.pattern.trim();
    if (!pattern) throw new Error("pattern is required");
    data.pattern = pattern;
  }
  if (input.merchantId !== undefined) {
    data.merchantId = input.merchantId?.trim() || null;
  }
  if (input.contactId !== undefined) {
    data.contactId = input.contactId?.trim() || null;
  }
  if (input.categoryId !== undefined) {
    data.categoryId = input.categoryId?.trim() || null;
  }
  if (input.why !== undefined) data.why = input.why?.trim() || null;
  if (input.enabled !== undefined) data.enabled = input.enabled;
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
  await prisma.bankRule.update({ where: { id }, data });
}

export async function deleteBankRule(id: string) {
  await prisma.bankRule.delete({ where: { id } });
}

export async function reorderBankRules(orderedIds: string[]) {
  let i = 0;
  for (const id of orderedIds) {
    await prisma.bankRule.update({
      where: { id },
      data: { sortOrder: i },
    });
    i += 1;
  }
}

/** Ensure a merchant_key exists for this memo fingerprint under the merchant. */
export async function ensureMerchantKeyForMemo(
  merchantId: string,
  memo: string | null | undefined,
) {
  const key = merchantKey(memo);
  if (!key || key === "unknown") return;
  const existing = await prisma.merchantKey.findFirst({
    where: { key },
    select: { id: true, merchantId: true },
  });
  if (existing) {
    if (existing.merchantId !== merchantId) {
      await prisma.merchantKey.update({
        where: { id: existing.id },
        data: { merchantId },
      });
    }
    return;
  }
  await prisma.merchantKey.create({
    data: { merchantId, key },
  });
}

/** Create a merchant named after the contact when Who is set without a merchant. */
export async function ensureMerchantForContact(
  contactId: string,
  memo: string | null | undefined,
) {
  const contact = await prisma.contact.findUnique({
    where: { id: contactId },
    select: { id: true, name: true },
  });
  if (!contact) return null;

  const key = merchantKey(memo);
  if (key && key !== "unknown") {
    const byKey = await prisma.merchantKey.findFirst({
      where: { key },
      select: { merchantId: true },
    });
    if (byKey) return byKey.merchantId;
  }

  const byName = await prisma.merchant.findFirst({
    where: { name: contact.name },
    select: { id: true },
  });
  if (byName) {
    await ensureMerchantKeyForMemo(byName.id, memo);
    await prisma.merchant.update({
      where: { id: byName.id },
      data: { defaultContactId: contact.id },
    });
    return byName.id;
  }

  const merchant = await prisma.merchant.create({
    data: {
      name: contact.name,
      defaultContactId: contact.id,
    },
    select: { id: true },
  });
  await ensureMerchantKeyForMemo(merchant.id, memo);
  return merchant.id;
}
