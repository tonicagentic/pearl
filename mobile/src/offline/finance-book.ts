import { formatReportMoney as money, sumMoney } from "@/lib/finance/report-policy";
import type { FinanceChange } from "@/lib/finance/manual-change";
import type { PaymentLedger } from "@/lib/finance/tax/payment-match";
import type { TaxInputs } from "../finance-tax-inputs";
import type { FilingReview } from "../finance-tax-documents";
import type {
  CategoryGroup, FinanceAccount, FinanceBankRule, FinanceBill, FinanceContact,
  FinanceEntity, FinanceHomeDetail, FinanceHomeListItem, FinanceMerchant, FinanceVehicleDetail,
  FinanceVehicleListItem, FinancesTransaction, HealthPlan, PlanSummaryPayload, TaxProfile,
  fetchFinanceAccounts,
} from "../finances-client";
import { inbox, monthly, updateBillReminder } from "./finance-reports";

export type FinanceBook = {
  versions: Record<string, string>;
  accounts: Awaited<ReturnType<typeof fetchFinanceAccounts>>;
  groups: CategoryGroup[];
  entities: { youId: string | null; entities: FinanceEntity[] };
  contacts: FinanceContact[];
  merchants: FinanceMerchant[];
  rules: FinanceBankRule[];
  bills: FinanceBill[];
  homes: FinanceHomeListItem[];
  home: Record<string, FinanceHomeDetail>;
  vehicles: FinanceVehicleListItem[];
  vehicle: Record<string, FinanceVehicleDetail>;
  health?: { year: number; plans: HealthPlan[] };
  profile?: TaxProfile;
  plan?: PlanSummaryPayload;
  inputs: Record<number, TaxInputs>;
  payments: Record<number, PaymentLedger>;
  forms: Record<number, FilingReview>;
};

export function rowById<T extends { id: string }>(rows: T[], id: string) {
  const row = rows.find(r => r.id === id);
  if (!row) throw new Error("Record unavailable. Refresh finances first.");
  return row;
}

function upsert<T extends { id: string }>(rows: T[], item: T) {
  const index = rows.findIndex(r => r.id === item.id);
  if (index === -1) rows.push(item);
  else rows[index] = item;
}

function slug(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

export function categories(book: FinanceBook) {
  return book.groups.flatMap(group => group.categories.map(category => ({ ...category,
    groupName: group.name, groupKind: group.kind, groupSlug: group.slug, groupId: group.id })));
}

function adjustAccount(account: FinanceAccount, before?: FinancesTransaction, after?: FinancesTransaction) {
  if (account.balance != null && account.source !== "plaid") {
    const direction = ["credit", "loan"].includes(account.type) ? -1 : 1;
    account.balance = sumMoney([account.balance, direction * (after?.amount ?? 0), -direction * (before?.amount ?? 0)]);
    account.balanceLabel = money(account.balance, { currency: account.currency });
  }
  const uncleared = (row?: FinancesTransaction) => Number(!!row && !row.pending && !row.reconciledAt);
  account.inboxCount = Math.max(0, account.inboxCount + Number(!!after && inbox(after)) - Number(!!before && inbox(before)));
  account.unclearedCount = Math.max(0, account.unclearedCount + uncleared(after) - uncleared(before));
  account.needsReconcile = account.unclearedCount > 0;
}

function editTransaction(book: FinanceBook, rows: Map<string, FinancesTransaction>, change: FinanceChange) {
  const { id } = change;
  const before = rows.get(id);
  const accounts = book.accounts.accounts;
  const options = categories(book);
  let row: FinancesTransaction;
  if (change.op === "transaction.create") {
    const data = change.data;
    const account = rowById(accounts, data.accountId);
    row = { id, date: data.date, amount: data.amount, type: data.type, memo: data.memo ?? null,
      account: { id: account.id, name: account.name, type: account.type }, currency: account.currency,
      entityId: account.entityId, manual: true, pending: false,
      category: options.find(c => c.id === data.categoryId) ?? null, billId: data.billId,
      bill: book.bills.find(b => b.id === data.billId) ?? null };
  } else {
    if (!before) throw new Error("Download this entry before editing it.");
    row = { ...before };
  }
  const account = accounts.find(a => a.id === row.account?.id);
  if (change.op === "transaction.delete") {
    if (account) adjustAccount(account, before);
    rows.delete(id);
    return;
  }
  if (change.op === "transaction.create" || change.op === "transaction.correct") {
    const data = change.data;
    row.date = new Date(data.date).toISOString();
    row.type = data.type;
    row.memo = data.memo?.trim() || null;
    row.amount = Math.abs(data.amount) * (row.type === "income" ? 1 : -1);
    row.amountLabel = money(row.amount, { signed: true, currency: row.currency });
  }
  if (change.op === "transaction.patch") {
    const data = change.data;
    if (data.categoryId !== undefined) row.category = options.find(c => c.id === data.categoryId) ?? null;
    if (data.merchantId !== undefined) row.merchant = book.merchants.find(m => m.id === data.merchantId) ?? null;
    if (data.contactId !== undefined) row.contact = book.contacts.find(c => c.id === data.contactId) ?? null;
    if (data.billId !== undefined) {
      row.billId = data.billId;
      row.bill = book.bills.find(b => b.id === data.billId) ?? null;
    }
    if (data.why !== undefined) row.why = data.why;
    if (data.counterpartyAccountId !== undefined) {
      row.counterpartyAccount = accounts.find(a => a.id === data.counterpartyAccountId) ?? null;
      if (row.counterpartyAccount?.id !== before?.counterpartyAccount?.id) row.transferPairId = null;
    }
    const cat = row.category;
    const transfer = ["credit-card-payments", "transfers"].includes(cat?.slug ?? "");
    if (data.counterpartyAccountId) {
      row.type = "transfer";
      if (!transfer) row.category = options.find(c => c.slug === (row.counterpartyAccount?.type === "credit" ? "credit-card-payments" : "transfers")) ?? null;
    } else if (data.categoryId !== undefined || data.counterpartyAccountId === null || data.type) {
      if (data.counterpartyAccountId === null && data.categoryId === undefined && transfer) row.category = null;
      if (!transfer || data.counterpartyAccountId === null) {
        row.counterpartyAccount = null;
        row.transferPairId = null;
      }
      row.type = data.type ?? (!row.category ? (row.type === "transfer" ? row.amount > 0 ? "income" : "expense" : row.type)
        : transfer ? "transfer" : cat?.groupSlug === "taxes" || cat?.slug?.includes("tax") ? "tax_payment"
          : cat?.groupSlug === "income" ? "income" : cat?.groupKind === "lifestyle" || cat?.groupKind === "inbox" ? "expense" : row.type);
    }
  }
  if (inbox(row) || row.pending || row.plaidReviewReason) row.reconciledAt = null;
  row.status = row.pending ? "pending" : inbox(row) ? "inbox" : row.reconciledAt ? "cleared" : "categorized";
  if (account) adjustAccount(account, before, row);
  rows.set(id, row);
}

function editTax(inputs: TaxInputs, change: Extract<FinanceChange, { op: "tax.edit" }>) {
  const { values: v, intent } = change.data;
  const id = change.id;
  if (intent === "setup") Object.assign(inputs.profile, v);
  if (intent === "review") inputs.profile.businessExpensesReviewedAt = v.reviewed ? new Date().toISOString() : null;
  if (intent === "income") {
    const business = v.taxCharacter === "schedule_c";
    const expenses = business ? inputs.activities.find(a => a.id === id)?.expenses ?? 0 : null;
    const kind = String(v.taxCharacter);
    upsert(inputs.activities, {
      id, posted: false, entityId: String(v.entityId), label: String(v.label), taxCharacter: kind,
      formType: kind === "w2_wages" ? "w2" : kind.startsWith("k1") ? "k1" : kind,
      grossReceipts: v.grossReceipts ?? null, expenses, qbiAmount: v.qbiAmount ?? null,
      profit: business ? sumMoney([Number(v.grossReceipts), -Number(expenses)]) : Number(v.profit),
      ssWages: v.ssWages ?? null, medicareWages: v.medicareWages ?? null,
    });
    if (business) inputs.profile.businessExpensesReviewedAt = null;
  }
  if (intent === "removeIncome") {
    inputs.activities = inputs.activities.filter(a => a.id !== id);
    inputs.expenses = inputs.expenses.filter(e => e.activityId !== id);
  }
  if (intent === "gain") upsert(inputs.gains, { id, posted: false, description: String(v.description),
    date: v.date ? String(v.date) : null, term: String(v.term), proceeds: Number(v.proceeds), basis: Number(v.basis) });
  if (intent === "removeGain") inputs.gains = inputs.gains.filter(a => a.id !== id);
  if (intent === "expenses") {
    const row = rowById(inputs.activities, String(v.activityId));
    inputs.expenses = inputs.expenses.filter(e => e.activityId !== row.id);
    const items = Object.entries(v.amounts as Record<string, number>);
    for (const [category, amount] of items) if (amount) inputs.expenses.push({ activityId: row.id, category, amount });
    row.expenses = sumMoney(items.map(([category, amount]) => category === "meals" ? Math.round(Math.round(amount * 100) / 2) / 100 : amount));
    row.profit = sumMoney([row.grossReceipts ?? 0, -row.expenses]);
    inputs.profile.businessExpensesReviewedAt = null;
  }
}

/** Operates only on a private copy read from the encrypted account store. */
export function applyFinanceChange(book: FinanceBook, rows: Map<string, FinancesTransaction>, change: FinanceChange) {
  const { id } = change;
  const options = categories(book);
  const category = (key?: string | null) => options.find(c => c.id === key) ?? null;
  switch (change.op) {
    case "transaction.create":
    case "transaction.patch":
    case "transaction.correct":
    case "transaction.delete": return editTransaction(book, rows, change);
    case "group.create": upsert(book.groups, { id, name: change.data.name, kind: "lifestyle", slug: slug(change.data.name), categories: [] }); break;
    case "group.patch": Object.assign(rowById(book.groups, id), change.data); break;
    case "category.create": {
      const { name, groupId } = change.data;
      upsert(rowById(book.groups, groupId).categories, { id, name, slug: slug(name), code: null, monthActualLabel: money(0) });
      break;
    }
    case "category.patch": {
      const group = book.groups.find(g => g.categories.some(c => c.id === id));
      if (group && change.data.isArchived) group.categories = group.categories.filter(c => c.id !== id);
      else if (group && change.data.name) rowById(group.categories, id).name = change.data.name;
      break;
    }
    case "bill.create":
    case "bill.patch": {
      const prev = book.bills.find(b => b.id === id), data = change.data;
      const amount = data.amount ?? prev?.amount ?? 0;
      const nextDate = data.nextDate === undefined ? prev?.nextDate ?? null : data.nextDate;
      const target = category(data.categoryId) ?? prev?.category;
      if (!target) throw new Error("Choose a downloaded category.");
      const bill = { name: prev?.name ?? "", notes: null, cadence: "monthly", isActive: true, ...prev, ...data,
        id, amount, amountLabel: money(amount), nextDate, nextDateLabel: nextDate?.slice(0, 10) ?? null, category: target };
      if (book.plan && (nextDate || prev?.nextDate)) updateBillReminder(book.plan, prev, bill);
      upsert(book.bills, bill);
      break;
    }
    case "contact.create": upsert(book.contacts, { id, kind: "org", notes: null, ...change.data }); break;
    case "contact.patch": Object.assign(rowById(book.contacts, id), change.data); break;
    case "contact.delete": book.contacts = book.contacts.filter(c => c.id !== id); break;
    case "merchant.create":
    case "merchant.patch": {
      const old = book.merchants.find(m => m.id === id);
      const { keys, ...fields } = change.data;
      const item = { id, name: "", defaultContactId: null, defaultCategoryId: null, domain: null, ...old, ...fields };
      upsert(book.merchants, { ...item, keys: keys?.map((key, i) => ({ id: `${id}-${i}`, key })) ?? old?.keys ?? [],
        defaultContact: book.contacts.find(c => c.id === item.defaultContactId) ?? null, defaultCategory: category(item.defaultCategoryId) });
      break;
    }
    case "merchant.delete": book.merchants = book.merchants.filter(m => m.id !== id); break;
    case "rule.create":
    case "rule.patch": {
      const rule = { id, name: "", pattern: "", matchType: "contains", enabled: true, why: null,
        merchantId: null, contactId: null, categoryId: null, sortOrder: book.rules.length,
        ...book.rules.find(r => r.id === id), ...change.data };
      upsert(book.rules, { ...rule, category: category(rule.categoryId), contact: book.contacts.find(c => c.id === rule.contactId) ?? null,
        merchant: book.merchants.find(m => m.id === rule.merchantId) ?? null });
      break;
    }
    case "rule.delete": book.rules = book.rules.filter(r => r.id !== id); break;
    case "rules.reorder": book.rules = change.data.orderedIds.map((key, sortOrder) => ({ ...rowById(book.rules, key), sortOrder })); break;
    case "entity.create": {
      const owner = book.entities.entities.find(e => e.id === change.data.ownerId);
      upsert(book.entities.entities, { id, ...change.data, slug: slug(change.data.name),
        owners: owner ? [{ ownerEntityId: owner.id, ownerName: owner.name, percent: change.data.percent ?? 100 }] : [] });
      break;
    }
    case "entity.patch": Object.assign(rowById(book.entities.entities, id), change.data); break;
    case "goal.create":
    case "goal.patch": {
      if (!book.plan) throw new Error("Download your plan first.");
      const goal = { id, name: "", kind: "save" as const, isActive: true, targetAmount: 0, fundedAmount: 0, monthlySetAside: 0,
        ...book.plan.goals.find(g => g.id === id), ...change.data };
      upsert(book.plan.goals, { ...goal, targetAmountLabel: money(goal.targetAmount), fundedAmountLabel: money(goal.fundedAmount),
        monthlySetAsideLabel: money(goal.monthlySetAside), progressPercent: Math.min(100, Math.round(goal.fundedAmount * 100 / (goal.targetAmount || 1))) });
      break;
    }
    case "future.patch": if (book.plan) Object.assign(book.plan.future.plan, change.data); break;
    case "home.create":
    case "home.patch":
    case "line.patch": {
      const key = change.op === "line.patch" ? change.data.homeId : id;
      if (change.op === "home.create") book.home[key] = { id, occupancy: "rent", isPrimary: false, addressLine1: null,
        addressLine2: null, city: null, region: null, postalCode: null, estimatedValue: null, notes: null, lines: [], ...change.data };
      const h = book.home[key];
      if (!h) throw new Error("Download this home first.");
      if (change.op === "home.patch") Object.assign(h, change.data);
      if (change.op === "line.patch") {
        const line = rowById(h.lines, id);
        Object.assign(line, change.data);
        line.amountLabel = money(line.amount);
      }
      if (h.isPrimary) {
        for (const item of book.homes) item.isPrimary = item.id === key;
        for (const item of Object.values(book.home)) item.isPrimary = item.id === key;
      }
      upsert(book.homes, { id: key, name: h.name, occupancy: h.occupancy, isPrimary: h.isPrimary, lineCount: h.lines.length,
        addressLabel: h.addressLine1, locality: [h.city, h.region].filter(Boolean).join(", ") || null,
        estimatedValueLabel: h.estimatedValue == null ? null : money(h.estimatedValue),
        monthlyPlanLabel: money(sumMoney(h.lines.map(l => monthly(l.amount, l.cadence)))) });
      break;
    }
    case "vehicle.create":
    case "vehicle.patch": {
      if (change.op === "vehicle.create") book.vehicle[id] = { id, ownership: "own", make: null, model: null, year: null,
        estimatedValue: null, notes: null, insuranceCarrier: null, insurancePolicyNumber: null, insuranceAmount: null,
        insuranceCadence: "monthly", insuranceRenewsOn: null, ...change.data };
      const v = book.vehicle[id];
      if (!v) throw new Error("Download this vehicle first.");
      Object.assign(v, change.data);
      upsert(book.vehicles, { id, name: v.name, title: v.name, ownershipLabel: v.ownership,
        details: [v.year, v.make, v.model].filter(Boolean).join(" ") || null,
        estimatedValueLabel: v.estimatedValue == null ? null : money(v.estimatedValue),
        monthlyPlanLabel: money(monthly(v.insuranceAmount ?? 0, v.insuranceCadence)) });
      break;
    }
    case "health.create":
    case "health.patch": {
      if (!book.health) throw new Error("Download your plans first.");
      const item = { id, year: book.health.year, carrier: "", planName: "", coverageType: "medical", premiumMonthly: 0,
        deductible: null, oopMax: null, categoryName: null, ...book.health.plans.find(p => p.id === id), ...change.data };
      upsert(book.health.plans, { ...item, premiumMonthlyLabel: money(item.premiumMonthly) });
      break;
    }
    case "profile.patch": {
      if (!book.profile) throw new Error("Download your profile first.");
      Object.assign(book.profile, change.data);
      break;
    }
    case "tax.edit": editTax(book.inputs[change.data.year], change); break;
    case "form.create": {
      const review = book.forms?.[change.data.year];
      if (!review) throw new Error("Download the filing checklist first.");
      upsert(review.documents, { id, ...change.data, revision: 0, status: "ready", manual: true,
        canReopen: false, error: null, fileName: "Manual entry", detectedYear: null, lines: [], withholding: [] });
      break;
    }
    case "form.edit": {
      const { year, action, fields, entityId, lineId, status } = change.data;
      const doc = rowById(book.forms[year].documents, id);
      if (doc.status === "committed" || doc.status === "extracting") throw new Error("Refresh the form before editing.");
      if (action === "assign" && entityId) {
        doc.entityId = entityId;
        for (const line of doc.lines) Object.assign(line, { entityId, status: "pending" });
      } else if (action === "reject") {
        for (const line of doc.lines) line.status = "rejected";
      } else if (action === "add" && lineId && fields) {
        upsert(doc.lines, { id: lineId, ...fields, sourceBox: "Manual entry", status: "accepted",
          entityId: doc.entityId, committedActivityId: null, committedCapitalGainId: null });
      } else if (action === "edit" && lineId && status) {
        Object.assign(rowById(doc.lines, lineId), fields, { status });
      } else throw new Error("Check your changes to this form.");
      doc.status = action === "reject" ? "rejected" : "ready";
      doc.revision++;
      // Only the server can prepare the final withholding comparison.
      doc.withholding = [];
      break;
    }
    case "payment.create": upsert(book.payments[change.data.year].payments, { id, ...change.data, changed: false, transactionId: null }); break;
    case "payment.delete": {
      const ledger = book.payments[change.data.year];
      ledger.payments = ledger.payments.filter(p => p.id !== id);
      break;
    }
  }
}
