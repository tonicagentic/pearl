import { prisma } from "@/lib/finance/prisma";
import { merchantKey } from "@/lib/finance/merchant-categorize";
import { resolveMerchantDomain } from "@/lib/finance/merchant-domain";
import { bankRuleMatchesMemo, matchBankRule, type BankRuleMatchType } from "@/lib/finance/classify-match";
import { inboxForClassification } from "@/lib/finance/classification-review";

async function maybeSetMerchantDomain(
  merchantId: string,
  opts: { name?: string | null; keys?: string[]; force?: boolean },
) {
  const existing = await prisma.merchant.findUnique({
    where: { id: merchantId },
    select: { domain: true, name: true },
  });
  if (!existing) return;
  if (existing.domain && !opts.force) return;
  const domain = resolveMerchantDomain({
    name: opts.name ?? existing.name,
    keys: opts.keys,
  });
  if (!domain || domain === existing.domain) return;
  await prisma.merchant.update({
    where: { id: merchantId },
    data: { domain },
  });
}

const MATCH_TYPES = new Set<BankRuleMatchType>([
  "contains",
  "starts_with",
  "exact",
]);

function normalizeMatchType(value: string | undefined): BankRuleMatchType {
  const v = (value ?? "contains").trim() as BankRuleMatchType;
  if (!MATCH_TYPES.has(v)) throw new Error("Choose a valid memo match.");
  return v;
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

  // Lazy-fill domain for merchants created before domain resolution existed.
  for (const m of merchants) {
    if (m.domain) continue;
    const domain = resolveMerchantDomain({
      name: m.name,
      keys: m.keys.map((k) => k.key),
    });
    if (!domain) continue;
    await prisma.merchant.update({
      where: { id: m.id },
      data: { domain },
    });
    m.domain = domain;
  }

  return {
    merchants: merchants.map((m) => ({
      id: m.id,
      name: m.name,
      domain: m.domain ?? null,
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
  const rawKeys = input.keys?.map((k) => k.trim()).filter(Boolean) ?? [];
  const keys = [...new Set(rawKeys.map((k) => merchantKey(k) || k.toLowerCase()))];
  const domain = resolveMerchantDomain({ name, keys });
  const merchant = await prisma.merchant.create({
    data: {
      name,
      domain,
      defaultContactId: input.defaultContactId?.trim() || null,
      defaultCategoryId: input.defaultCategoryId?.trim() || null,
    },
    select: { id: true },
  });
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
  let keys: string[] | undefined;
  if (input.keys !== undefined) {
    await prisma.merchantKey.deleteMany({ where: { merchantId: id } });
    keys = [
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
  if (input.name !== undefined || input.keys !== undefined) {
    const merchant = await prisma.merchant.findUnique({
      where: { id },
      select: {
        name: true,
        keys: { select: { key: true } },
      },
    });
    if (merchant) {
      await maybeSetMerchantDomain(id, {
        name: merchant.name,
        keys: keys ?? merchant.keys.map((k) => k.key),
        force: true,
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

async function validateRuleTargets(input: PatchBankRuleInput) {
  const categoryId = input.categoryId?.trim() || null;
  const contactId = input.contactId?.trim() || null;
  const merchantId = input.merchantId?.trim() || null;
  const why = input.why?.trim() || null;
  if (!categoryId && !contactId && !merchantId && !why) {
    throw new Error("Choose a category, contact, merchant or note for this rule.");
  }
  if (categoryId) {
    const category = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!category || category.isArchived || category.slug === "uncategorized") {
      throw new Error("Choose an active category.");
    }
  }
  if (contactId && !(await prisma.contact.findUnique({ where: { id: contactId } }))) {
    throw new Error("Choose an existing contact.");
  }
  if (merchantId && !(await prisma.merchant.findUnique({ where: { id: merchantId } }))) {
    throw new Error("Choose an existing merchant.");
  }
  return { categoryId, contactId, merchantId, why };
}

/** Preview a new last-priority rule against the same batch as the daily pass. */
export async function previewBankRule(input: CreateBankRuleInput) {
  if (!input.pattern.trim() || !input.name.trim()) throw new Error("Name and pattern are required.");
  await validateRuleTargets(input);
  const matchType = normalizeMatchType(input.matchType);
  const rules = await prisma.bankRule.findMany({ where: { enabled: true } });
  const rows = await inboxForClassification(500);
  const matching = rows.filter((r) => bankRuleMatchesMemo(r.memo, { matchType, pattern: input.pattern }));
  const eligible = matching.filter((r) => !matchBankRule(r.memo, rules));
  return {
    checked: rows.length,
    count: eligible.length,
    shadowed: matching.length - eligible.length,
    examples: eligible.slice(0, 5).map(({ id, memo, date, amount, currency, accountName }) => ({
      id, memo, date: date.toISOString().slice(0, 10), amount, currency, accountName,
    })),
  };
}

export async function createBankRule(input: CreateBankRuleInput) {
  const name = input.name.trim();
  const pattern = input.pattern.trim();
  if (!name || !pattern) throw new Error("name and pattern are required");
  const targets = await validateRuleTargets(input);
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
      ...targets,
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
  if (input.enabled !== false) {
    const existing = await prisma.bankRule.findUnique({ where: { id } });
    if (!existing) throw new Error("Rule not found.");
    await validateRuleTargets({ ...existing, ...data });
  }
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

/**
 * Resolve/create a merchant from a memo, attach the key, and optionally update
 * default Who/What. Returns the merchant id to link on the transaction.
 */
export async function learnMerchantFromTxn(input: {
  memo: string | null | undefined;
  categoryId?: string | null;
  contactId?: string | null;
  merchantId?: string | null;
  /** When true (manual edits), always bump merchant defaults. */
  forceDefaults?: boolean;
}): Promise<string | null> {
  const key = merchantKey(input.memo);
  let merchantId = input.merchantId?.trim() || null;

  if (!merchantId && key && key !== "unknown") {
    const byKey = await prisma.merchantKey.findFirst({
      where: { key },
      select: { merchantId: true },
    });
    merchantId = byKey?.merchantId ?? null;
  }

  if (!merchantId && input.contactId) {
    merchantId = await ensureMerchantForContact(input.contactId, input.memo);
  }

  if (!merchantId) {
    if (!key || key === "unknown") return null;
    const displayName =
      (input.memo ?? "").trim().slice(0, 64) || key;
    const byName = await prisma.merchant.findFirst({
      where: { name: displayName },
      select: { id: true },
    });
    if (byName) {
      merchantId = byName.id;
    } else {
      const domain = resolveMerchantDomain({
        name: displayName,
        keys: key ? [key] : [],
      });
      const created = await prisma.merchant.create({
        data: {
          name: displayName,
          domain,
          defaultCategoryId: input.categoryId?.trim() || null,
          defaultContactId: input.contactId?.trim() || null,
        },
        select: { id: true },
      });
      merchantId = created.id;
    }
  }

  await ensureMerchantKeyForMemo(merchantId, input.memo);

  const merchant = await prisma.merchant.findUnique({
    where: { id: merchantId },
    select: {
      id: true,
      name: true,
      domain: true,
      defaultCategoryId: true,
      defaultContactId: true,
      keys: { select: { key: true } },
    },
  });
  if (!merchant) return merchantId;

  const nextCategory = input.categoryId?.trim() || null;
  const nextContact = input.contactId?.trim() || null;
  const data: {
    defaultCategoryId?: string | null;
    defaultContactId?: string | null;
    domain?: string | null;
  } = {};
  if (nextCategory) {
    if (input.forceDefaults || !merchant.defaultCategoryId) {
      data.defaultCategoryId = nextCategory;
    }
  }
  if (nextContact) {
    if (input.forceDefaults || !merchant.defaultContactId) {
      data.defaultContactId = nextContact;
    }
  }
  if (!merchant.domain) {
    const domain = resolveMerchantDomain({
      name: merchant.name,
      keys: merchant.keys.map((k) => k.key),
    });
    if (domain) data.domain = domain;
  }
  if (Object.keys(data).length > 0) {
    await prisma.merchant.update({ where: { id: merchantId }, data });
  }

  return merchantId;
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

  const domain = resolveMerchantDomain({
    name: contact.name,
    keys: key && key !== "unknown" ? [key] : [],
  });
  const merchant = await prisma.merchant.create({
    data: {
      name: contact.name,
      domain,
      defaultContactId: contact.id,
    },
    select: { id: true },
  });
  await ensureMerchantKeyForMemo(merchant.id, memo);
  return merchant.id;
}
