import { z } from "zod";
import { budgetForecastAmountLimit, budgetIncomeCharacters } from "../../lib/finance/budget-contract.ts";
import { financeWrite } from "../../lib/finance/manual-change.ts";
import { body, error, id, json, signedIn } from "./schema.mjs";

const str = z.string();
const num = z.number();
const count = z.int().nonnegative();
const bool = z.boolean();
const date = z.iso.date();
const instant = z.iso.datetime();
const nullableText = str.nullable();
const nullableNumber = num.nullable();
const nullableTime = instant.nullable();
const trimmed = str.trim().min(1);
const digest = str.regex(/^[a-f0-9]{64}$/);
const ok = z.object({ ok: z.literal(true) });
const errorBody = z.object({ error: str });
const signedOut = error("No valid Pearl session");
const named = z.object({ id, name: str });
const namedCategory = named.extend({ slug: str });
const cacheControl = { "Cache-Control": { schema: { type: "string", const: "private, no-store" } } };
const privateJson = (description, schema) => ({ ...json(description, schema), headers: cacheControl });
const byId = description => ({ params: z.object({ id: id.describe(description) }) });

// Classification and rule management: api-v1-classify.ts and classification-review.ts.
const matchType = z.enum(["contains", "starts_with", "exact"]);
const targets = {
  merchantId: str.nullish().describe("Pearl merchant ID. Null or blank clears the target."),
  contactId: str.nullish().describe("Pearl contact ID. Null or blank clears the target."),
  categoryId: str.nullish().describe("Active spending or ledger category ID, excluding Uncategorized. Null or blank clears it."),
  why: str.nullish().describe("Optional note to apply to matching transactions."),
};
const bankRuleWrite = z.object({
  name: trimmed, pattern: trimmed,
  matchType: matchType.optional(),
  ...targets,
  enabled: bool.optional(),
  sortOrder: z.int().optional(),
});
const createBankRule = bankRuleWrite.extend({
  matchType: matchType.default("contains"),
  enabled: bool.default(true),
  sortOrder: bankRuleWrite.shape.sortOrder.describe("If omitted, appends after the last rule."),
});
const bankRulePayload = z.object({
  rules: z.array(named.extend({
    matchType: str, pattern: str,
    merchantId: nullableText, merchant: named.nullable(),
    contactId: nullableText, contact: named.nullable(),
    categoryId: nullableText, category: namedCategory.nullable(),
    why: nullableText, enabled: bool, sortOrder: z.int(),
  })),
});
const contactWrite = z.object({
  name: trimmed,
  kind: str.optional().describe("A trimmed value of 'person' selects a person; other values use 'org'."),
  notes: str.nullish(),
});
const contactPayload = z.object({
  contacts: z.array(named.extend({ kind: str, notes: nullableText })),
});
const merchantWrite = z.object({
  name: trimmed,
  defaultContactId: str.nullish(),
  defaultCategoryId: str.nullish(),
  keys: z.array(str).optional().describe("Memo aliases, normalized and deduplicated. Supplying this list replaces all existing keys on update."),
});
const merchantPayload = z.object({
  merchants: z.array(named.extend({
    domain: nullableText, defaultContactId: nullableText, defaultContact: named.nullable(),
    defaultCategoryId: nullableText, defaultCategory: namedCategory.nullable(),
    keys: z.array(z.object({ id, key: str })),
  })),
});
const automationId = trimmed.max(256);
const automationWrite = z.object({
  name: automationId, pattern: trimmed.max(512), matchType,
  merchantId: automationId.nullish(), contactId: automationId.nullish(), categoryId: automationId.nullish(),
  why: str.max(1000).nullish(),
});
const automationDecision = z.object({
  id: automationId, action: z.enum(["keep", "undo", "correct", "pair"]),
  categoryId: automationId.optional().describe("Required for 'correct'; must identify an active category available to the caller."),
});
const reviewLeg = z.object({
  id, account: str, date, amount: num, currency: str, memo: nullableText, description: str,
});
const automationPage = z.object({
  items: z.array(z.object({
    id, kind: z.enum(["classification", "pair", "possible_transfer", "duplicate"]),
    reason: str, canPair: bool, legs: z.array(reviewLeg),
  })).max(10),
  hasMore: bool,
});
const automationPreview = z.object({
  checked: count, count, shadowed: count,
  examples: z.array(z.object({ id, memo: nullableText, date, amount: num, currency: str, accountName: str })).max(5),
});

// Budget validators in budget.ts load the database module. Mirror their wire
// shapes here, reusing the domain constants from the dependency-free budget contract.
const period = { year: z.int().min(2000).max(2100), month: z.int().min(1).max(12) };
const budgetPeriodQuery = z.object({
  year: period.year.optional().describe("Defaults to the current year."),
  month: period.month.optional().describe("Defaults to the current month."),
  cashFlow: str.optional().describe("Pass '1' to include cash flow; other values omit it."),
});
const budgetCashFlowQuery = budgetPeriodQuery.pick({ cashFlow: true });
const summaryPeriodQuery = z.object({
  year: num.optional().describe("Values from 2000 to 2100 are truncated to an integer; omitted or out-of-range values use the current year."),
  month: num.optional().describe("Values from 1 to 12 are truncated to an integer; omitted or out-of-range values use the current month."),
});
const cents = num.multipleOf(0.01);
const budgetDollars = cents.nonnegative().lt(1e12);
const forecastDollars = cents.nonnegative().lt(budgetForecastAmountLimit);
const forecastIncome = z.strictObject({
  name: trimmed.max(100), taxCharacter: z.enum(budgetIncomeCharacters),
  expectedMonthly: forecastDollars,
  taxableMonthly: cents.gt(-budgetForecastAmountLimit).lt(budgetForecastAmountLimit).nullable(),
  federalWithholding: forecastDollars.nullable(),
  stateWithholding: forecastDollars.nullable(),
  localWithholding: forecastDollars.nullable(),
}).describe("For W-2 wages, taxable pay if supplied must cover take-home pay plus withholding. Only W-2 wages may include withholding; other tax characters besides Schedule C must leave taxable pay null.");
const budgetTarget = { categoryId: trimmed, cashPlan: budgetDollars };
const budgetChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("set_target"), ...period, ...budgetTarget }),
  z.strictObject({
    action: z.literal("apply_median_budget"), ...period,
    selected: z.array(z.strictObject({ ...budgetTarget, previousCashPlan: budgetDollars })).min(1)
      .describe("Select distinct categories from the current suggestions and echo both their proposed and previous amounts."),
  }),
  z.strictObject({
    action: z.literal("set_forecast"), ...period,
    revision: count.describe("Current forecast revision, or 0 if no forecast exists."),
    sources: z.array(forecastIncome).max(30), manualReserve: forecastDollars.nullable(),
  }),
]);
const planBudgetChange = z.object({ action: z.literal("upsert_envelope"), ...period, ...budgetTarget });
const budgetSummary = z.object({
  ...period,
  rows: z.array(z.object({
    categoryId: id, name: str, groupName: str, archived: bool, reviewed: bool, cashPlan: num, actual: num, remaining: num,
  })),
  planned: num, actual: num, remaining: num, inboxSpent: num,
  suggestions: z.array(z.object({ categoryId: id, cashPlan: num, previousCashPlan: num })),
  cashFlow: z.object({
    historical: bool,
    forecast: z.object({ revision: count, sources: z.array(forecastIncome), manualReserve: nullableNumber }).nullable(),
    expectedIncome: nullableNumber,
    tax: z.object({
      status: z.enum(["estimate", "partial", "unavailable"]), monthlyEstimate: nullableNumber,
      applied: nullableNumber, year: z.int(), filingStatus: nullableText, residentState: nullableText,
      residentLocality: nullableText, notes: z.array(str),
    }).nullable(),
    postedOutflows: nullableNumber, outstandingBills: nullableNumber, remainingSavings: nullableNumber,
    leftToSpend: nullableNumber, remainingCategoryTargets: nullableNumber, categoryTargetExcess: nullableNumber,
  }).optional(),
});

// Plan and spend projections: plan-summary.ts, future.ts, upcoming-summary.ts,
// future-math.ts, lifestyle.ts, bill-suggestions.ts, money-goals.ts, spend-summary.ts.
const amounts = (...keys) => Object.fromEntries(keys.flatMap(key => [[key, num], [`${key}Label`, str]]));
const upcomingWindow = z.object({ count, estimatedCount: count, ...amounts("total", "estimatedTotal") });
const upcoming = {
  upcoming: z.array(z.object({
    id, kind: z.enum(["bill", "tax", "trip", "rx", "appointment", "vision", "document"]),
    title: str, detail: str, date: nullableTime, dateLabel: nullableText,
    amount: nullableNumber, amountLabel: nullableText, href: str,
    estimated: bool.optional(), suggestionId: id.optional(),
  })),
  upcomingNext30Days: upcomingWindow,
  upcomingNext90Days: upcomingWindow,
};
const strategyKey = z.enum(["conservative", "balanced", "income", "growth", "custom"]);
const futurePlan = z.object({
  asOf: instant,
  plan: z.object({
    slug: str, desiredMonthlyLifestyle: nullableNumber, desiredMonthlyLifestyleLabel: nullableText,
    strategyKey, horizonYears: z.int(), includeCashInPortfolio: bool, notes: nullableText,
    ...amounts("monthlyContribution", "expectedReturnRate", "inflationRate", "withdrawalRate", "taxBufferPercent"),
  }),
  lifestyle: z.object(amounts("currentMonthlyPlan", "currentLifestyleActual", "billsMonthlyBurn", "targetMonthly", "targetAnnual", "targetAnnualGross")),
  portfolio: z.object({
    ...amounts("investments", "cash", "startingPortfolio", "requiredNestEgg", "gap", "fundedPercent", "currentPassiveMonthly"),
    alreadyIndependent: bool,
  }),
  projection: z.object({
    series: z.array(z.object({
      year: z.int(), yearIndex: count, nominalBalance: num, realBalance: num, totalContributed: num,
      totalGrowth: num, sustainableAnnualIncome: num, sustainableMonthlyIncome: num, coversLifestyle: bool,
    })),
    crossoverYear: z.int().nullable(), crossoverYearReal: z.int().nullable(),
    crossoverYearLabel: nullableText, crossoverYearRealLabel: nullableText,
    ...amounts("endingNominal", "endingReal"),
    milestones: z.array(z.object({
      yearIndex: count, year: z.int(), nominalBalanceLabel: str, realBalanceLabel: str,
      sustainableMonthlyLabel: str, coversLifestyle: bool,
    })),
  }),
  strategies: z.array(z.object({
    key: strategyKey, label: str, description: str, expectedReturnRate: num, withdrawalRate: num, inflationRate: num,
  })),
  incomeCapacity: z.object(amounts("expectedMonthlyIncome", "suggestedContribution")),
  ...upcoming,
  bills: z.array(named.extend({
    cadence: str, nextDateLabel: nullableText, categoryName: str, ...amounts("amount", "monthlyEquivalent"),
  })),
});
const monthLifestyle = z.object({
  ...period, lifestyleCost: num, cashPaid: num, taxCash: num, incomeCash: num,
  savingsRateCash: nullableNumber, savingsRateLifestyle: nullableNumber,
  rows: z.array(z.object({
    categoryId: id, categoryName: str, categorySlug: str, groupId: id, groupName: str, groupSlug: str,
    groupKind: str, cashPlan: num, cashActual: num, lifestyleActual: num, reviewed: bool,
  })),
  unreviewedGroups: z.array(str),
});
const planSummary = z.object({
  ...period, monthLabel: str, ...upcoming,
  envelopes: z.array(z.object({ categoryId: id, label: str, groupName: str, ...amounts("cashPlan", "cashActual", "remaining") })),
  envelopeTotals: z.object(amounts("planned", "actual", "goalsSetAside", "reserved")),
  goals: z.array(named.extend({
    kind: z.enum(["save", "spend"]), ...amounts("targetAmount", "fundedAmount", "monthlySetAside"),
    progressPercent: count, targetDate: nullableTime, targetDateLabel: nullableText, priority: z.int(),
    isActive: bool, categoryId: nullableText, notes: nullableText,
  })),
  billSuggestions: z.array(named.extend({
    revision: str, fingerprint: str, categoryName: nullableText, hitCount: count,
    sampleTxnIds: z.array(id), samples: z.array(z.object({ id, dateLabel: str, amountLabel: str })),
    lastSeenAt: instant, lastSeenLabel: str, nextDate: instant, nextDateLabel: str,
    status: z.literal("pending"), estimated: bool, categoryId: nullableText, cadence: str, ...amounts("amount"),
  })),
  recentBillLinks: z.array(z.object({
    transactionId: id, memo: nullableText, dateLabel: str, billId: id, billName: str, ...amounts("amount"),
  })),
  future: futurePlan,
  lifestyle: monthLifestyle,
});
const spendSummary = z.object({
  ...period, label: str, from: instant, to: instant,
  ...amounts("totalSpent", "inboxSpent", "billsMonthlyBurn", "billsMonthPaid"),
  groups: z.array(z.object({ groupId: nullableText, name: str, amount: num })),
  categories: z.array(z.object({ categoryId: nullableText, groupId: nullableText, name: str, groupName: str, amount: num })),
  bills: z.array(named.extend({
    isActive: bool, cadence: str, nextDate: nullableTime, nextDateLabel: nullableText,
    categoryId: id, categoryName: str, groupName: str, ...amounts("amount", "monthlyExpected", "monthPaid"),
  })),
  billCategoryOptions: z.array(z.object({ id, label: str })),
});

// Register and offline history share the serialized transaction page.
const bankFreshness = z.object({
  asOf: nullableTime.describe("Oldest known bank check; null if any connected item has no check."),
  lastRefreshedAt: nullableTime,
  staleItemCount: count, needsReconnectCount: count, itemCount: count,
});
const registerAccount = named.extend({ type: str });
const registerCategory = namedCategory.extend({ code: nullableText, groupName: str, groupKind: str });
const transactionCursor = str.describe("Opaque cursor: pass nextCursor from the preceding page unchanged.");
const transactionPage = z.object({
  items: z.array(z.object({
    id, revision: str, manual: bool, currency: str.optional(), entityId: id,
    date: instant, memo: nullableText, amount: num, amountLabel: str, plaidReviewReason: nullableText,
    type: str, balanceAfter: num.describe("Running account balance when accountId is provided; zero otherwise."),
    balanceAfterLabel: str.optional(),
    account: registerAccount.nullable(),
    category: registerCategory.extend({
      groupName: nullableText, groupId: id.optional(), groupKind: str.optional(), groupSlug: str.optional(),
    }).nullable(),
    contact: named.extend({ kind: str }).nullable(), merchant: named.nullable(),
    billId: nullableText, bill: named.nullable(), transferPairId: nullableText,
    counterpartyAccount: registerAccount.nullable(), why: nullableText, trip: named.nullable(),
    pending: bool, reconciledAt: nullableTime, status: z.enum(["pending", "inbox", "categorized", "cleared"]),
  })).max(100),
  nextCursor: transactionCursor.nullable(), hasMore: bool,
});
const transactionList = transactionPage.extend({
  filterOptions: z.object({
    accounts: z.array(registerAccount.extend({ entityId: id, entityName: str })),
    entities: z.array(named), categories: z.array(registerCategory),
    bills: z.array(named.extend({ categoryId: id })).optional().describe("Omitted on the empty-category shortcut."),
  }).optional(),
  freshness: bankFreshness.optional(),
});
const transactionQuery = z.object({
  limit: z.int().optional().describe("Defaults to 40; clamped to 1–100."),
  cursor: transactionCursor.optional().describe("Pass nextCursor from the previous page; invalid cursors are ignored."),
  year: z.int().min(1900).max(9999).optional().describe("Use with month and without from/to to select a calendar month."),
  month: period.month.optional().describe("Use with year and without from/to."),
  from: str.optional().describe("Inclusive date or timestamp. Invalid dates are ignored."),
  to: str.optional().describe("Exclusive date or timestamp. Invalid dates are ignored."),
  accountId: id.optional(), entityId: id.optional(),
  categoryId: id.optional(),
  categoryIds: str.optional().describe("Comma-separated list of category IDs. Takes precedence over categoryId."),
  groupId: id.optional().describe("Filter by group ID when no explicit category filter is supplied. Takes precedence over groupName."),
  groupName: str.optional().describe("Filter by group name when no explicit category filter or groupId is supplied. 'Inbox' enables inboxOnly."),
  tripId: id.optional(), type: str.optional().describe("Exact ledger transaction type."),
  q: str.optional().describe("Substring search of the transaction memo."),
  inboxOnly: str.optional().describe("'1' or 'true' selects Inbox entries."),
  spendOnly: str.optional().describe("'1' or 'true' selects posted spending entries."),
  includeMeta: str.optional().describe("Defaults to included when omitted. If supplied, only '1' or 'true' includes filter options and bank freshness."),
});
const historyStamp = z.object({ stamp: str.describe("Opaque revision for the caller's transaction history.") });
const offlineState = z.union([
  historyStamp.extend({
    versions: z.record(str, str).describe("Per-record versions keyed by resource kind and ID (for example, 'rules:all'). Keys vary with the caller's ledger."),
  }),
  transactionPage,
  historyStamp,
]);

// Plaid feed data is projected; access credentials and provider transaction IDs
// are not returned. Status is stored as text, so older state labels may appear.
const plaidEnv = z.enum(["sandbox", "development", "production"]);
const plaidStatus = str.describe("Bank state, such as linked, importing, active, awaiting_bank, login_required, error, or archived.");
const plaidFeed = z.object({
  id, institutionName: str, status: plaidStatus, accountCount: count, reviewCount: count,
  newAccountsAvailable: bool, updatedAt: instant, lastSyncedAt: nullableTime,
  lastRefreshedAt: nullableTime, lastSuccessfulUpdate: nullableTime,
});
const feeds = z.array(plaidFeed);
const accounts = z.object({
  sandbox: bool,
  archivedAccounts: z.array(named.extend({ currency: str, entityId: id, entityName: str })),
  accounts: z.array(registerAccount.extend({
    source: str, sourceLabel: z.enum(["Manual", "Plaid"]), currency: str,
    balance: num, balanceLabel: str, balanceAsOf: instant, balanceWarning: nullableText,
    entityId: id, entityName: str, inboxCount: count, unclearedCount: count,
    needsReconcile: bool, institutionName: nullableText,
  })),
  feeds,
});
const syncCounters = { added: count, modified: count, removed: count, flagged: count };
const syncState = z.object({
  ok: bool, status: plaidStatus, ...syncCounters,
  coalesced: bool.optional(), refreshed: bool.optional(), refreshSkipped: str.nullish(),
  error: str.optional(),
});
const classification = {
  classify: z.null().describe("Classification runs asynchronously; no inline result."),
  classificationQueued: bool,
};
const syncOptions = z.object({ allowRefresh: bool.default(true), forceRefresh: bool.default(false) });
const linkResult = z.object({ itemId: id, relinked: bool, sync: syncState, ...classification });
const exchangeInput = z.union([
  z.object({ plaidItemId: trimmed.describe("Pearl item ID after Plaid Link update mode. Takes precedence over a public token.") }),
  z.object({
    publicToken: trimmed.meta({ description: "Short-lived public token issued by Plaid Link.", writeOnly: true }),
    entityId: trimmed.describe("Pearl entity that will own the new accounts."),
    institutionName: str.nullish().describe("Fallback display name if Plaid does not supply one."),
    relinkAccountId: str.optional().describe("Optional archived Pearl account to relink."),
  }),
]);
const reviewDecision = z.enum(["keep", "skip", "import"]);
const plaidReviewPage = z.object({
  items: z.array(z.object({
    id: digest, accountId: id, transactionId: id.nullable(), reason: str, date: date.nullable(),
    amount: nullableNumber, memo: nullableText, pending: bool.nullable(), held: bool,
    actions: z.array(reviewDecision), accountName: str, currency: str, itemId: id.nullable(),
  })).max(100),
  nextCursor: digest.nullable(),
});
const webhookInput = z.looseObject({
  webhook_type: str, webhook_code: str,
  item_id: str.optional().describe("Provider-issued Plaid item ID, not the Pearl item ID used by signed-in routes."),
  error: z.looseObject({ error_code: str.optional() }).nullish(),
}).describe("Plaid event payload. Additional provider-defined properties vary by webhook type and are not required by Pearl.");
const webhookResult = syncState.extend({
  id, webhookCode: str, found: z.literal(true), institutionName: nullableText,
  ...classification,
});
const webhookSuccess = z.union([
  ok.extend({ ignored: z.literal(true) }),
  ok.extend({ webhookCode: str, found: z.literal(false) }),
  ok.extend({
    webhookCode: str, found: z.literal(true), id, status: plaidStatus,
    institutionName: nullableText, notify: bool.optional(),
  }),
  webhookResult,
]);

export function registerContracts(registry) {
  registry.registerComponent("securitySchemes", "plaidWebhookVerification", {
    type: "apiKey", in: "header", name: "Plaid-Verification",
    description: "Plaid-signed verification JWT for the exact request body.",
  });
  function operation(tag, method, suffix, summary, description, responses, request) {
    registry.registerPath({
      method,
      path: `/api/v1/${tag.toLowerCase()}/${suffix}`,
      tags: [tag],
      summary,
      description: `${description} Only the signed-in user's finance records are accessible.`,
      security: signedIn,
      ...(request && { request }),
      responses: { ...responses, 401: signedOut },
    });
  }
  const finances = (...args) => operation("Finances", ...args);
  const plaid = (...args) => operation("Plaid", ...args);

  finances("get", "automation", "List classification reviews",
    "Returns up to ten unresolved classification, transfer and duplicate reviews, newest first.",
    { 200: privateJson("Classification review page", automationPage), 400: error("Invalid offset") },
    { query: z.object({ offset: count.default(0) }) });
  finances("post", "automation", "Preview a bank rule",
    "Read-only preview against up to 500 eligible Inbox transactions. Existing enabled rules have priority. Supply at least one valid target or a nonblank note.",
    { 200: json("Match counts and up to five examples", automationPreview), 400: error("Invalid rule details or targets") },
    { body: body(automationWrite) });
  finances("patch", "automation", "Resolve a classification review",
    "Keep, undo, correct, or pair a review where its kind allows the action. Correcting a classification requires a category; pairing requires canPair.",
    { 200: json("Review resolved", ok), 400: error("Malformed review action"), 409: error("Review or transaction changed, or the action is unavailable") },
    { body: body(automationDecision) });

  for (const [path, singular, plural, payload, input, createNote, updateNote] of [
    ["bank-rules", "bank rule", "bank rules", bankRulePayload, bankRuleWrite,
      "Create a memo-matching rule with at least one valid target or a note. Alternatively, pass orderedIds to reorder existing rules.",
      "Updates rule fields. Unless explicitly disabling the rule, the result must have at least one valid target or a note."],
    ["contacts", "contact", "contacts", contactPayload, contactWrite,
      "Create a person or organization to use in transaction classification.",
      "Updates the contact; omitting a field leaves it unchanged."],
    ["merchants", "merchant", "merchants", merchantPayload, merchantWrite,
      "Create a merchant with optional default contact, default category and memo aliases.",
      "Updates the merchant. Send null or blank to clear a default, or an empty keys list to clear its aliases."],
  ]) {
    const rules = path === "bank-rules";
    const listing = json(`Updated ${plural}`, payload);
    finances("get", path, `List ${plural}`,
      rules ? "Rules are ordered by sort order, then by name." : "Entries are ordered by name.",
      { 200: json(`Current ${plural}`, payload) });
    finances("post", path, rules ? "Create or reorder bank rules" : `Create a ${singular}`, createNote,
      {
        ...(rules && { 200: json("Reordered bank rules", payload) }),
        201: json(`Created ${singular} ID and updated ${plural}`, payload.extend({ createdId: id })),
        400: error(`Invalid ${singular} data or write failed`),
      },
      { body: body(rules ? z.union([
        z.object({ orderedIds: z.array(id).describe("Updates the listed rules in array order. Takes precedence over create fields.") }),
        createBankRule,
      ]) : input) });
    finances("patch", `${path}/{id}`, `Update a ${singular}`, updateNote,
      { 200: listing, 400: error(`Invalid update, unavailable ${singular}, or write failed`) },
      { ...byId(`Pearl ${singular} ID.`), body: body(input.partial()) });
    finances("delete", `${path}/{id}`, `Delete a ${singular}`,
      `Deletes the selected ${singular} and returns the resulting list.`,
      { 200: listing, 400: error(`Unavailable ${singular} or deletion failed`) },
      byId(`Pearl ${singular} ID.`));
  }

  finances("get", "budget", "Read a monthly budget",
    "Returns category targets, actual spending and median suggestions. Cash flow is available on request; past months do not apply today's assumptions.",
    { 200: json("Monthly budget", budgetSummary), 400: error("Invalid budget month"), 500: error("Could not load the budget") },
    { query: budgetPeriodQuery });
  finances("post", "budget", "Save a budget target, suggestions, or forecast",
    "Changes one month. Targets require active spending categories. Median suggestions must still match their current preview. Forecast changes require the current revision, are limited to current or future months, and always include cash flow in the response.",
    { 200: json("Updated monthly budget", budgetSummary), 400: error("Invalid amounts or targets, historical forecast, or stale suggestion or revision"), 500: error("Could not load or save the budget") },
    { body: body(budgetChange), query: budgetCashFlowQuery });
  finances("get", "plan-summary", "Read the finance plan summary",
    "Returns a selected month's envelopes and actuals, alongside active goals, upcoming obligations, bill suggestions and the current long-term projection.",
    { 200: json("Finance plan", planSummary), 500: error("Could not build the plan summary") },
    { query: summaryPeriodQuery });
  finances("post", "plan-summary", "Update one budget envelope",
    "Saves one active category's cash target for the specified month and returns the updated plan. Bulk suggestions are handled through the budget endpoint.",
    { 200: json("Updated finance plan", planSummary), 400: error("Unsupported action or invalid month, category or target"), 500: error("Update failed") },
    { body: body(planBudgetChange) });
  finances("get", "spend-summary", "Read the monthly spending summary",
    "Reports posted lifestyle spending, separate Inbox spending and bill totals. Account and entity filters apply to spending and bill payments, not scheduled bill amounts.",
    { 200: json("Monthly spending rollup", spendSummary) },
    { query: summaryPeriodQuery.extend({ accountId: str.optional(), entityId: str.optional() }) });
  finances("get", "transactions", "List finance transactions",
    "Returns a newest-first transaction page with optional register filters and bank freshness. A group with no matching categories can return an empty page with empty filter options even when metadata was disabled.",
    { 200: json("Transaction page", transactionList) },
    { query: transactionQuery });
  finances("post", "run-classify", "Run transaction classification",
    "Runs duplicate detection, transfer pairing, categorization, bill matching and reconciliation checks for the caller. Classification does not mark transactions reviewed.",
    {
      200: json("Classification run counters", z.object({
        runId: str,
        dedupe: z.object({ checked: count, collapsedCount: count, flaggedCount: count }),
        categorize: z.object({ inboxCount: count, appliedCount: count }),
        billMatch: z.object({ checked: count, matchedCount: count }),
        transfers: z.object({ checked: count, pairedCount: count, flaggedCount: count }),
        reconcile: z.object({ checked: count, clearedCount: count }),
      })),
      429: {
        ...error("Classification rate limit exceeded"),
        headers: { "Retry-After": { description: "Seconds to wait", schema: { type: "integer" } } },
      },
      500: error("Classification failed"),
    });
  finances("get", "offline", "Read offline versions or transaction history",
    "By default returns record versions and a history stamp. Presence of history selects a transaction page of up to 100 rows; otherwise presence of stamp returns only the history stamp. Cursor syntax is validated in all modes.",
    { 200: privateJson("Record versions, history stamp, or transaction page", offlineState), 400: error("Invalid history cursor") },
    { query: z.object({
      history: str.optional().describe("Presence selects history regardless of the value; takes precedence over stamp."),
      stamp: str.optional().describe("Presence selects stamp-only mode if history is absent."),
      cursor: transactionCursor.optional(),
    }) });
  finances("post", "offline", "Commit one offline finance edit",
    "Retry an identical edit with the same mutationId to retrieve its receipt. Updates, deletions and rule changes require the current version or the previous mutation's ID for the same record. Transaction corrections or deletions are limited to eligible unreviewed manual income and expenses. Tax edits also validate the selected tax year and intent: income requires entityId, label and taxCharacter; removeIncome requires id and entityId; gain requires description, proceeds, basis and term; removeGain requires id; expenses requires activityId and a nonempty amounts map.",
    {
      200: privateJson("Edit receipt", z.object({ id, version: str.describe("New record version, or 'deleted' after a deletion.") })),
      400: error("Invalid edit, fields, or tax-year state"),
      409: error("Record revision, mutation receipt, tax edit, or payment conflict"),
      500: error("Could not sync this financial record"),
    },
    { body: body(financeWrite) });

  plaid("post", "link-token", "Start Plaid Link",
    "Creates a short-lived Link token for a new connection. Supply an owned Pearl item ID to open update mode for reconnecting or selecting accounts.",
    {
      200: json("Plaid Link token and environment", z.object({ linkToken: str, env: plaidEnv, sandbox: bool })),
      400: json("Item unavailable or Link could not start", errorBody.extend({ env: plaidEnv, sandbox: bool })),
      503: json("Plaid not configured", errorBody.extend({ env: plaidEnv, sandbox: bool })),
    },
    { body: body(z.object({ plaidItemId: str.nullish().describe("Omit or leave empty for a new connection.") }), false) });
  plaid("post", "exchange", "Complete Plaid Link or reconnect",
    "Exchange a Link public token to attach accounts to an owned Pearl entity, or supply an owned Pearl item ID after completing Link update mode. Inspect sync.ok and sync.status even on HTTP 200.",
    {
      200: json("Linked or reconnected item, import state and feeds", z.union([
        linkResult.extend({ feeds }),
        z.object({ itemId: id, reconnected: bool, sync: syncState, feeds, ...classification }),
      ])),
      400: error("Missing token or entity ID, or Plaid Link failed"),
      404: error("Plaid item not found"),
      409: error("Entity, archived account, or linked-bank conflict"),
      503: error("Plaid not configured"),
    },
    { body: body(exchangeInput) });
  plaid("post", "sandbox-link", "Link the Plaid sandbox bank",
    "Connects the test institution in Plaid Sandbox, optionally relinking an owned archived account. The sync result may indicate that the import is pending or failed.",
    {
      200: json("Linked item and refreshed accounts", accounts.extend(linkResult.shape)),
      400: json("Missing entity ID or sandbox link failed", errorBody.extend({ env: plaidEnv.optional() })),
      403: json("Sandbox link not available in this environment", errorBody.extend({ env: plaidEnv })),
      409: json("Entity, archived account, or linked-bank conflict", errorBody.extend({ env: plaidEnv })),
      503: json("Plaid not configured", errorBody.extend({ env: plaidEnv })),
    },
    { body: body(z.object({ entityId: trimmed, relinkAccountId: str.optional() })) });

  plaid("delete", "items/{id}", "Disconnect a Plaid item",
    "Archives the item's accounts locally without deleting their history. The revoked flag reports whether provider access revocation was confirmed.",
    {
      200: json("Disconnected item and refreshed accounts", accounts.extend({
        ...ok.shape, archived: z.literal(true), revoked: bool,
      })),
      404: error("Plaid item not found"),
    }, byId("Pearl Plaid item ID."));
  plaid("delete", "accounts/{id}/permanent", "Permanently delete an archived bank account",
    "Deletes an owned, disconnected Plaid account and its transaction history. The account must already be archived.",
    {
      200: json("Deletion confirmed and refreshed accounts", accounts.extend(ok.shape)),
      400: error("Confirmation must be DELETE"),
      404: error("Archived account not found"),
    },
    { ...byId("Archived Pearl account ID."), body: body(z.object({ confirm: z.literal("DELETE") })) });

  plaid("post", "items/{id}/sync", "Sync one Plaid item",
    "Imports available Plaid transactions for the selected item. Refresh options control whether to request new institution data, which may arrive asynchronously.",
    {
      200: json("Import ran, is awaiting the bank, or is already underway", syncState.extend({ ok: z.literal(true), ...classification, feeds })),
      400: json("Sync failed or the connection needs attention", syncState.extend({ ok: z.literal(false), ...classification, feeds })),
      404: error("Plaid item not found"),
      503: error("Plaid not configured"),
    },
    { ...byId("Pearl Plaid item ID."), body: body(syncOptions, false) });
  plaid("post", "sync-all", "Sync all Plaid items",
    "Imports available transactions for the caller's linked banks. Individual bank failures are reported in results, not as the request's HTTP status.",
    {
      200: json("Import outcomes and feed freshness", z.object({
        itemCount: count, okCount: count, failCount: count, pendingCount: count,
        results: z.array(z.union([
          syncState.extend({ id, institutionName: str }),
          z.object({ id, institutionName: str, ok: z.literal(false), status: z.literal("error"), error: str }),
        ])),
        ...classification, feeds, freshness: bankFreshness,
      })),
      503: error("Plaid not configured"),
    },
    { body: body(syncOptions, false) });
  plaid("get", "reviews", "List Plaid transaction reviews",
    "Lists flagged ledger transactions and held bank changes in cursor order. Use the actions on each entry to choose a valid decision.",
    { 200: json("Bank review page", plaidReviewPage), 400: error("Invalid review cursor") },
    { query: z.object({ cursor: str.regex(/^(?:[a-f0-9]{64})?$/).optional().describe("Pass nextCursor from the previous page unchanged.") }) });
  plaid("post", "reviews", "Resolve a Plaid transaction review",
    "Keep a flagged ledger entry, skip a held change, or explicitly import an eligible held transaction. Decisions refer to the current review ID; reload after a conflict.",
    {
      200: json("Decision applied", ok.extend({ classificationQueued: bool })),
      400: error("Invalid bank review decision"),
      409: error("Review is stale, unavailable, or does not allow the action"),
    },
    { body: body(z.object({ id: digest, action: reviewDecision })) });
  registry.registerPath({
    method: "post", path: "/api/v1/plaid/webhook", tags: ["Plaid"],
    summary: "Receive a signed Plaid webhook",
    description: "Provider-only callback. Pearl verifies the Plaid-Verification credential against the raw body instead of using a Pearl session, and resolves the owning user from the Plaid item. Unsupported events or events without an item ID are acknowledged and ignored.",
    security: [{ plaidWebhookVerification: [] }],
    request: { body: body(webhookInput) },
    responses: {
      200: json("Accepted or ignored event, item update, or import outcome", webhookSuccess),
      400: error("Invalid JSON or missing webhook type or code"),
      401: error("Missing or invalid Plaid webhook signature"),
      404: error("Unknown Plaid item"),
      500: error("Webhook processing failed"),
      503: json("Plaid not configured or webhook should be retried after an in-progress or failed sync",
        z.union([errorBody, webhookResult.extend({ status: z.enum(["importing", "error"]) })])),
    },
  });
}
