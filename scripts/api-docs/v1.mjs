import { z } from "zod";
import { billCadences } from "../../lib/finance/bill-input.ts";
import { STRATEGY_PRESETS } from "../../lib/finance/future-math.ts";
import { statementRequest } from "../../lib/finance/statement-reconciliation.ts";
import { body, error, id, json, signedIn } from "./schema.mjs";

const str = z.string();
const num = z.number();
const int = z.int();
const bool = z.boolean();
const date = z.iso.date();
const timestamp = z.iso.datetime();
const nullableText = str.nullable();
const nullableNumber = num.nullable();
const nullableTime = timestamp.nullable();
const nonBlank = str.regex(/\S/, "Must contain a non-whitespace character");
const numericText = str.regex(/^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/);
const numericInput = z.union([num, numericText]);
const dateInput = str.describe("A date string, such as YYYY-MM-DD or an ISO date-time.");
const named = z.object({ id, name: str });
const idResult = z.object({ id });
const idParams = z.object({ id });
const yearMonth = z.object({ year: int, month: int });
const yearQuery = int.describe("Defaults to the current year.");
const monthQuery = int.min(1).max(12).describe("Defaults to the current month.");
const scopeQuery = { accountId: id.optional(), entityId: id.optional() };
const amountLabel = z.object({ amount: num, amountLabel: str });
const monthlyPlan = z.object({ monthlyPlan: num, monthlyPlanLabel: str });
const estimatedValue = z.object({ estimatedValue: nullableNumber, estimatedValueLabel: nullableText });
const created = (schema) => schema.extend({ createdId: id });
const labeled = (...keys) => Object.fromEntries(keys.flatMap((key) => [[key, num], [`${key}Label`, str]]));

// Accounts, transaction register, and statement reconciliation.
const registerAccount = named.extend({ type: str });
const registerAccountOption = registerAccount.extend({ entityId: id, entityName: str });
const accountsPayload = z.object({
  sandbox: bool,
  archivedAccounts: named.extend({ currency: str, entityId: id, entityName: str }).array(),
  accounts: registerAccountOption.extend({
    source: str, sourceLabel: z.enum(["Manual", "Plaid"]), currency: str,
    balance: num, balanceLabel: str, balanceAsOf: timestamp, balanceWarning: nullableText,
    unclearedCount: int, inboxCount: int, needsReconcile: bool, institutionName: nullableText,
  }).array(),
  feeds: z.object({
    id, institutionName: str, status: str, accountCount: int, reviewCount: int,
    newAccountsAvailable: bool, updatedAt: timestamp, lastSyncedAt: nullableTime,
    lastRefreshedAt: nullableTime, lastSuccessfulUpdate: nullableTime,
  }).array(),
});

const cursor = str.describe("Pagination token from `nextCursor` (ISO date-time, `|`, then transaction ID).");
const categoryKey = named.extend({ slug: str });
const transactionCategory = categoryKey.extend({
  code: nullableText, groupName: nullableText, groupId: id.optional(),
  groupKind: str.optional(), groupSlug: str.optional(),
});
const transactionCommon = z.object({
  id, revision: str, manual: bool, entityId: id, date: timestamp, memo: nullableText,
  ...amountLabel.shape, type: str, plaidReviewReason: nullableText, why: nullableText,
  counterpartyAccount: registerAccount.nullable(), contact: named.extend({ kind: str }).nullable(),
  merchant: named.nullable(), billId: id.nullable(), bill: named.nullable(),
  transferPairId: id.nullable(), pending: bool, reconciledAt: nullableTime,
  status: z.enum(["pending", "inbox", "categorized", "cleared"]),
});
const transactionDetail = transactionCommon.extend({
  currency: str, account: registerAccount.nullable(), category: transactionCategory.nullable(),
  trip: named.nullable(),
});
const transactionsList = z.object({
  items: transactionDetail.extend({
    currency: str.optional(), balanceAfter: num, balanceAfterLabel: str.optional(),
  }).array(),
  nextCursor: cursor.nullable(),
  hasMore: bool,
  freshness: z.object({
    asOf: nullableTime, lastRefreshedAt: nullableTime, staleItemCount: int, needsReconnectCount: int, itemCount: int,
  }),
  filterOptions: z.object({
    accounts: registerAccountOption.array(),
    entities: named.array(),
    bills: named.extend({ categoryId: id }).array(),
    categories: categoryKey.extend({ code: nullableText, groupName: str, groupKind: str }).array(),
  }),
});
const unclearedTransactions = z.object({
  accountId: id, total: int, nextCursor: cursor.nullable(),
  items: transactionCommon.extend({
    currency: str, account: registerAccount, merchantKey: str,
    category: categoryKey.extend({ groupKind: str.optional() }).nullable(),
    ruleMatch: named.extend({ sortOrder: int }).nullable(),
  }).array(),
  recent: z.object({ id, date: timestamp, memo: nullableText, amountLabel: str }).array(),
});
const reconcileInput = z.object({ transactionIds: id.array().min(1), reconciled: bool.default(true) });
const reconcileResult = z.object({
  accountId: id, updated: int, accountIds: id.array(), skipped: int,
  reasons: z.record(str, int).describe("Skipped-row counts keyed by reason."),
  skippedRows: z.object({ id, reason: str }).array(),
});
const transactionTypes = z.enum(["income", "expense", "refund", "distribution", "contribution", "transfer", "tax_payment"]);
const manualTransaction = z.object({
  accountId: id,
  amount: numericInput.describe("Nonzero amount in dollars, with no more than two decimal places. Only a transfer uses the sign as entered."),
  type: transactionTypes, date, memo: nullableText.optional(), categoryId: id.nullish(),
  billId: id.nullish(), tripId: id.nullish(),
});
const transactionEdit = z.object({
  expectedRevision: str.optional().describe("Required when `learnMerchant` is true or `reconcile` is supplied."),
  learnMerchant: bool.optional(),
  categoryId: id.nullish(), contactId: id.nullish(), merchantId: id.nullish(), why: nullableText.optional(),
  type: str.optional(), billId: id.nullish(), tripId: id.nullish(), counterpartyAccountId: id.nullish(),
  reconcile: bool.optional(),
});
const transactionQuery = z.object({
  ...scopeQuery, cursor: cursor.optional(),
  limit: int.optional().describe("Defaults to 40; clamped to 1–100."),
  categoryId: id.optional(), categoryIds: str.optional().describe("Comma-separated category IDs; takes precedence over categoryId."),
  tripId: id.optional(), type: str.optional(), q: str.optional().describe("Memo text filter."),
  inboxOnly: str.optional().describe("Set to `1` or `true` to filter to the inbox."),
  spendOnly: str.optional().describe("Set to `1` or `true` to restrict the result to spending."),
  from: dateInput.optional().describe("Inclusive date or date-time."),
  to: dateInput.optional().describe("Exclusive date or date-time."),
  year: int.min(1900).max(9999).optional().describe("Used with month only when neither from nor to is supplied."),
  month: int.min(1).max(12).optional().describe("Used with year only when neither from nor to is supplied."),
});

const statementTerms = { start: date, end: date, openingCents: int, endingCents: int, lineCount: int };
const statementLine = z.object({ date, memo: str, cents: int });
const postedLine = statementLine.extend({ id });
const statementMatch = postedLine.extend({ csvIndex: int.nullable() });
const statementData = {
  ...statementTerms, liability: bool, currency: str, csv: statementLine.array().nullable(),
  matches: statementMatch.array(),
};
// Raw Drizzle SQL returns timestamptz as PostgreSQL text, without ISO conversion.
const statementClosedAt = str.describe("PostgreSQL timestamp with time zone, such as `2026-12-25 16:00:00+00`.");
const statementSummary = z.object({ ...statementTerms, id, revision: int, closedAt: statementClosedAt.nullable(), changed: bool });
const statementList = z.object({ statements: statementSummary.array(), currency: str, liability: bool });
const statementDetail = statementSummary.extend({
  ...statementData, posted: postedLine.array(), stale: statementMatch.array(),
  unmatchedIds: id.array(), unmatchedCsv: int.array(), activityCents: int, calculatedCents: int,
  differenceCents: int, exceptions: str.array(),
  history: z.object({ ...statementData, revision: int, closedAt: statementClosedAt }).array(),
});
const statementResponse = (description, schema) => ({
  ...json(description, schema),
  headers: { "Cache-Control": { schema: { type: "string", const: "private, no-store" } } },
});

// Bills, categories, entities, personal documents, and goals.
const cadence = z.enum(billCadences.map(({ value }) => value));
const billAmount = num.positive().lt(1e12).multipleOf(0.01).describe("Dollar amount with no more than two decimal places.");
const billInputFields = {
  name: nonBlank, categoryId: nonBlank, amount: billAmount, cadence: cadence.optional(),
  notes: nullableText.optional(), nextDate: date.nullish(),
};
const billInput = z.object(billInputFields);
const billEdit = z.object({ ...billInputFields, isActive: bool }).partial();
const billsPayload = z.object({
  bills: named.extend({
    ...amountLabel.shape, cadence: str, notes: nullableText, nextDate: nullableTime,
    nextDateLabel: nullableText, isActive: bool, category: named.extend({ groupName: str }),
  }).array(),
  categoryOptions: z.object({ id, label: str }).array(),
});
const billSuggestionInput = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["accept", "skip", "dismiss"]), revision: str.optional() }),
  z.object({
    action: z.literal("edit"), revision: str.optional(),
    changes: z.object({
      amount: billAmount, nextDate: date.describe("Today or later."),
      cadence: cadence.exclude(["one_time"]), categoryId: id.nullable(),
    }),
  }),
]);
const billSuggestionResult = z.union([idResult, z.object({ billId: id, suggestionId: id, linkedCount: int })]);
const groupKind = z.enum(["lifestyle", "cash_only"]);
const groupOption = categoryKey.extend({ kind: groupKind });
const categoriesPayload = z.object({
  period: yearMonth,
  groups: groupOption.extend({
    categories: categoryKey.extend({
      code: nullableText, sortOrder: int, monthActual: num, monthActualLabel: str,
    }).array(),
  }).array(),
  groupOptions: groupOption.array(),
});
const createCategory = z.object({
  name: nonBlank, groupId: nonBlank, slug: str.optional(), type: str.regex(/^(?!group$)[\s\S]*$/).optional(),
});
const createGroup = z.object({ name: nonBlank, kind: groupKind.optional(), slug: str.optional(), code: nullableText.optional() });
const createCategoryOrGroup = z.union([
  createGroup.extend({ type: z.literal("group"), groupId: str.nullish() }),
  createGroup.extend({ type: str.optional(), groupId: str.regex(/^\s*$/).nullish() }),
  createCategory,
]).describe("Creates a group when `type` is `group`, or when `groupId` is omitted, null, or blank. Otherwise creates a category in the named group.");

const entitiesPayload = z.object({
  youId: id.nullable(),
  entities: named.extend({
    slug: str, taxClass: str, notes: nullableText, equity: nullableNumber, equityLabel: nullableText,
    lookThroughEquity: nullableNumber, lookThroughEquityLabel: nullableText,
    owners: z.object({ ownerEntityId: id, ownerName: str, percent: num }).array(),
  }).array(),
});
const entityFields = z.object({ name: nonBlank, taxClass: nonBlank, slug: str.optional(), notes: nullableText.optional() });
const documentPayload = z.object({
  documents: named.extend({
    kind: str, kindLabel: str, holder: nullableText, issuer: nullableText, identifier: nullableText,
    issuedOn: nullableTime, renewsOn: nullableTime, renewsOnLabel: nullableText,
    notes: nullableText, status: z.enum(["overdue", "due_soon", "current", "no_date"]), statusLabel: str,
  }).array(),
  counts: z.object({ overdue: int, dueSoon: int, current: int, noDate: int }),
});
const goalKind = z.enum(["save", "spend"]);
const goalInput = z.object({
  name: nonBlank, kind: goalKind.optional(),
  targetAmount: z.union([num.nonnegative(), numericText.refine((value) => Number.isFinite(Number(value)) && Number(value) >= 0)])
    .describe("Nonnegative target amount in dollars."),
  fundedAmount: numericInput.optional(), targetDate: dateInput.nullish(),
  monthlySetAside: numericInput.optional(), priority: numericInput.optional(),
  categoryId: id.nullish(), notes: nullableText.optional(),
});
const goalEdit = goalInput.partial().extend({ name: str.optional(), targetAmount: numericInput.optional(), isActive: bool.optional() });
const goal = named.extend({
  kind: goalKind, ...labeled("targetAmount", "fundedAmount", "monthlySetAside"), progressPercent: int,
  targetDate: nullableTime, targetDateLabel: nullableText, priority: int, isActive: bool,
  categoryId: id.nullable(), notes: nullableText,
});
const goalsPayload = z.object({ goals: goal.array() });

// Financial reports and forecasts.
const composition = z.object({ cash: num, investments: num, otherAssets: num, liabilities: num, totalAssets: num });
const upcomingItem = z.object({
  id, kind: z.enum(["bill", "trip"]), title: str, detail: str,
  date: timestamp, amount: nullableNumber, amountLabel: nullableText,
});
const upcomingWindow = z.object({
  count: int, total: num, totalLabel: str, estimatedCount: int, estimatedTotal: num, estimatedTotalLabel: str,
});
const upcomingWindows = { upcomingNext30Days: upcomingWindow, upcomingNext90Days: upcomingWindow };
const summaryPayload = z.object({
  asOf: timestamp, period: yearMonth.extend({ label: str }),
  month: z.object(labeled("made", "spent", "net")),
  netWorth: z.object({ total: num, totalLabel: str, composition }),
  lifestyle: z.object(labeled("lifestyleCost", "cashPaid")),
  upcoming: upcomingItem.array(), ...upcomingWindows,
  user: named.extend({ email: z.email() }),
});
const balanceSheet = z.object({
  asOfYear: int, netWorth: num, netWorthLabel: str,
  composition: z.object(labeled("cash", "investments", "otherAssets", "liabilities", "totalAssets")),
  snapshots: named.extend({ slug: str, taxClass: str, ...labeled("assets", "liabilities", "equity", "lookThroughEquity") }).array(),
  holdings: named.extend({
    kind: z.enum(["bank", "brokerage", "asset", "liability"]), subtype: str, entityName: str,
    stakePercent: num, ...labeled("balance", "lookThrough"),
  }).array(),
  assets: named.extend({ type: str, ...labeled("value"), entityName: str, valueAsOf: nullableTime }).array(),
  liabilities: named.extend({ type: str, ...labeled("balance"), entityName: str }).array(),
});
const periodKind = z.enum(["month", "quarter", "ytd", "custom"]);
const reportLine = amountLabel.extend({ categoryId: id.nullable(), name: str, code: nullableText, groupName: nullableText });
const incomeStatement = z.object({
  period: z.object({ kind: periodKind, label: str, from: timestamp, to: timestamp }),
  totals: z.object(labeled("totalIncome", "totalExpenses", "totalTaxes", "operatingNet", "netAfterTax")),
  income: reportLine.array(), expenses: reportLine.array(), taxes: reportLine.array(),
  expenseGroups: amountLabel.extend({ name: str }).array(),
  months: z.object({
    month: int, label: str, ...labeled("totalIncome", "totalTaxes", "operatingNet", "netAfterTax", "ytdIncome", "ytdTaxes"),
  }).array().optional().describe("Included only for year-to-date reports."),
});
const incomeQuery = z.object({
  ...scopeQuery, period: periodKind.default("month"), year: yearQuery.optional(), month: monthQuery.optional(),
  quarter: int.min(1).max(4).optional().describe("Defaults to the current quarter when period is quarter."),
  from: dateInput.optional().describe("Inclusive; used together with to for a custom period."),
  to: dateInput.optional().describe("Exclusive; used together with from for a custom period."),
});

const strategyKey = z.enum(STRATEGY_PRESETS.map(({ key }) => key));
const planFields = z.object({
  desiredMonthlyLifestyle: nullableNumber, monthlyContribution: num,
  expectedReturnRate: num, inflationRate: num, withdrawalRate: num, horizonYears: int,
  includeCashInPortfolio: bool, taxBufferPercent: num, notes: nullableText,
});
const futureInput = planFields.partial().extend({
  strategyKey: str.optional().describe(`One of ${strategyKey.options.join(", ")}; unrecognized keys fall back to balanced.`),
  horizonYears: num.optional().describe("Truncated and clamped to 1–60 years."),
});
const projectionPoint = z.object({
  year: int, yearIndex: int, nominalBalance: num, realBalance: num, totalContributed: num,
  totalGrowth: num, sustainableAnnualIncome: num, sustainableMonthlyIncome: num, coversLifestyle: bool,
});
const futurePayload = z.object({
  asOf: timestamp,
  plan: planFields.extend({
    slug: z.literal("default"), strategyKey, desiredMonthlyLifestyleLabel: nullableText,
    monthlyContributionLabel: str, expectedReturnRateLabel: str, inflationRateLabel: str,
    withdrawalRateLabel: str, taxBufferPercentLabel: str,
  }),
  lifestyle: z.object(labeled("currentMonthlyPlan", "currentLifestyleActual", "billsMonthlyBurn", "targetMonthly", "targetAnnual", "targetAnnualGross")),
  portfolio: z.object({
    ...labeled("investments", "cash", "startingPortfolio", "requiredNestEgg", "gap", "fundedPercent", "currentPassiveMonthly"),
    alreadyIndependent: bool,
  }),
  projection: z.object({
    series: projectionPoint.array(), crossoverYear: int.nullable(), crossoverYearReal: int.nullable(),
    crossoverYearLabel: nullableText, crossoverYearRealLabel: nullableText, ...labeled("endingNominal", "endingReal"),
    milestones: z.object({
      yearIndex: int, year: int, nominalBalanceLabel: str, realBalanceLabel: str,
      sustainableMonthlyLabel: str, coversLifestyle: bool,
    }).array(),
  }),
  strategies: z.object({
    key: strategyKey, label: str, description: str, expectedReturnRate: num, withdrawalRate: num, inflationRate: num,
  }).array(),
  incomeCapacity: z.object(labeled("expectedMonthlyIncome", "suggestedContribution")),
  upcoming: upcomingItem.extend({
    kind: z.enum(["bill", "tax", "trip", "rx", "appointment", "vision", "document"]),
    dateLabel: nullableText, href: str, estimated: z.literal(true).optional(), suggestionId: id.optional(),
  }).array(),
  ...upcomingWindows,
  bills: named.extend({
    ...labeled("amount", "monthlyEquivalent"), cadence: str, nextDateLabel: nullableText, categoryName: str,
  }).array(),
});

// Lifestyle, homes, vehicles, health spending, and trips.
const homeCard = named.extend({
  city: nullableText, region: nullableText, locality: nullableText, occupancy: str,
  isPrimary: bool, lineCount: int, ...monthlyPlan.shape, estimatedValueLabel: nullableText,
});
const vehicleCard = named.extend({
  title: str, ownership: str, details: nullableText, lineCount: int,
  ...monthlyPlan.shape, estimatedValueLabel: nullableText,
});
const tripOverview = categoryKey.extend({
  destination: nullableText, startDate: nullableTime, ...labeled("plannedTotal"),
});
const lifestylePayload = yearMonth.extend({
  label: str, ...labeled("lifestyleCost", "cashPaid", "taxCash", "incomeCash"),
  savingsRateCash: nullableNumber, savingsRateLifestyle: nullableNumber, unreviewedGroups: str.array(),
  rows: z.object({
    categoryId: id, categoryName: str, groupName: str, reviewed: bool,
    ...labeled("cashPlan", "cashActual", "lifestyleActual"),
  }).array(),
  homes: homeCard.array(), vehicles: vehicleCard.array(), upcomingTrips: tripOverview.array(),
});
const homesPayload = z.object({
  homes: homeCard.extend({ addressLabel: nullableText, estimatedValue: nullableNumber }).array(),
});
const homeDetail = categoryKey.extend({
  occupancy: str, isPrimary: bool, addressLine1: nullableText, addressLine2: nullableText,
  city: nullableText, region: nullableText, postalCode: nullableText, locality: nullableText, addressLabel: nullableText,
  ...estimatedValue.shape, estimatedValueSource: nullableText, notes: nullableText, ...monthlyPlan.shape,
  lines: named.extend({
    kind: str, kindLabel: str, provider: nullableText, cadence: str, nextDate: date.nullable(),
    ...labeled("amount", "monthly"),
  }).array(),
});
const homeInput = z.object({
  name: nonBlank, occupancy: str.optional(), addressLine1: nullableText.optional(), addressLine2: nullableText.optional(),
  city: nullableText.optional(), region: nullableText.optional(), postalCode: nullableText.optional(),
  estimatedValue: nullableNumber.optional(), notes: nullableText.optional(), isPrimary: bool.optional(),
});
const homeEdit = homeInput.partial().extend({
  name: str.optional(), isPrimary: bool.optional().describe("Set to true to make this the primary home. False leaves primary status unchanged."),
});
const homeLineEdit = z.object({
  name: str.optional(), provider: nullableText.optional(), amount: numericInput.optional(),
  cadence: str.optional(), nextDate: dateInput.nullish(),
});
const vehiclesPayload = z.object({
  vehicles: vehicleCard.extend({ ownershipLabel: str, estimatedValue: nullableNumber }).array(),
});
const vehicleDetail = named.extend({
  title: str, ownership: str, ownershipLabel: str, make: nullableText, model: nullableText,
  year: int.nullable(), ...estimatedValue.shape, milesPerMonth: nullableNumber,
  fuelEstimateMonthly: nullableNumber, fuelEstimateMonthlyLabel: nullableText,
  registeredLine1: nullableText, registeredLine2: nullableText, registeredCity: nullableText, registeredRegion: nullableText,
  registrationRenewsOn: date.nullable(), registrationAmount: nullableNumber, registrationAmountLabel: nullableText,
  insuranceCarrier: nullableText, insurancePolicyNumber: nullableText, insuranceAmount: nullableNumber,
  insuranceAmountLabel: nullableText, insuranceCadence: str, insuranceRenewsOn: date.nullable(),
  notes: nullableText, details: nullableText, ...monthlyPlan.shape,
  lines: named.extend({ kind: str, kindLabel: str }).array(),
});
const vehicleInput = z.object({
  name: nonBlank, ownership: str.optional(), make: nullableText.optional(), model: nullableText.optional(),
  year: int.nullish(), estimatedValue: nullableNumber.optional(), notes: nullableText.optional(),
});
const vehicleEdit = vehicleInput.partial().extend({
  name: str.optional(), milesPerMonth: nullableNumber.optional(),
  registeredLine1: nullableText.optional(), registeredLine2: nullableText.optional(),
  registeredCity: nullableText.optional(), registeredRegion: nullableText.optional(), registrationRenewsOn: dateInput.nullish(),
  registrationAmount: nullableNumber.optional(), insuranceCarrier: nullableText.optional(),
  insurancePolicyNumber: nullableText.optional(), insuranceAmount: nullableNumber.optional(),
  insuranceCadence: str.optional(), insuranceRenewsOn: dateInput.nullish(),
});
const healthPlan = z.object({
  id, carrier: str, planName: str, coverageType: str, year: int, ...labeled("premiumMonthly"),
  deductible: nullableNumber, oopMax: nullableNumber, hsaEligible: bool, categoryId: id, notes: nullableText,
});
const recurringHealth = named.extend({ isActive: bool, ...amountLabel.shape, cadence: str, categoryName: nullableText });
const healthPayload = z.object({
  year: int, stats: z.object(labeled("annualPremiums", "rxMonthly", "careSeriesMonthly", "upcomingApptCost")),
  plans: healthPlan.extend({ deductibleLabel: nullableText, oopMaxLabel: nullableText, categoryName: nullableText }).array(),
  prescriptions: recurringHealth.array(),
  appointments: named.extend({
    status: str, scheduledAt: nullableTime, scheduledAtLabel: nullableText,
    ...labeled("expectedCost"), categoryName: nullableText,
  }).array(),
  recurringCare: recurringHealth.extend({ nextDate: nullableTime }).array(),
});
const healthPlanInput = z.object({
  year: numericInput, coverageType: str.optional(), carrier: nonBlank, planName: nonBlank,
  premiumMonthly: numericInput.optional(), deductible: nullableNumber.optional(), oopMax: nullableNumber.optional(),
  hsaEligible: bool.optional(), notes: nullableText.optional(), categoryId: str.optional(),
});
const healthPlanEdit = healthPlanInput.partial().extend({ carrier: str.optional(), planName: str.optional() });
const healthPlanResult = z.object({ plan: healthPlan });
const tripCommon = tripOverview.extend({
  status: str, statusLabel: str, endDate: nullableTime, startDateLabel: nullableText, ...labeled("actualTotal"),
});
const tripsPayload = z.object({
  trips: tripCommon.extend({ homeName: nullableText, upcoming: bool, legSummary: nullableText }).array(),
});
const tripDetail = tripCommon.extend({
  notes: nullableText, endDateLabel: nullableText,
  home: named.extend({ city: nullableText, region: nullableText }).nullable(),
  legs: z.object({
    id, originIata: str, destinationIata: str, destination: nullableText, departureDate: nullableTime,
    departureDateLabel: nullableText,
  }).array(),
  lines: named.extend({
    kind: str, kindLabel: str, ...labeled("plannedAmount"), bookingStatus: str, categoryName: nullableText,
  }).array(),
  dayItems: z.object({
    id, date: timestamp, dateLabel: str, kind: str, title: str, notes: nullableText, time: nullableText,
  }).array(),
});

// Coach returns stored JSON. Payload keys depend on the insight kind, and older
// entries can omit fields (for example cent values) or contain historical keys.
const filingAmounts = z.object({ single: num, mfj: num, mfs: num, hoh: num });
const bracket = z.object({ upTo: nullableNumber, rate: num, baseTax: num.optional() });
const filingBrackets = z.object({ single: bracket.array(), mfj: bracket.array(), mfs: bracket.array(), hoh: bracket.array() });
const stateTaxTables = z.object({
  standardDeduction: filingAmounts, brackets: filingBrackets,
  mentalHealthRate: num.optional(), mentalHealthThreshold: num.optional(),
});
const taxTables = z.object({
  year: int,
  federal: z.object({
    standardDeduction: filingAmounts, brackets: filingBrackets, ltcgBrackets: filingBrackets,
    qbi: z.object({ rate: num, threshold: filingAmounts, phaseoutWidth: filingAmounts }),
    niitThreshold: filingAmounts, addlMedicareThreshold: filingAmounts,
  }),
  ca: stateTaxTables,
  states: z.object({
    CA: stateTaxTables, CO: z.object({ flatRate: num, standardDeduction: filingAmounts.optional() }), NY: stateTaxTables,
  }),
  localities: z.object({ NYC: stateTaxTables }),
  se: z.object({ ssWageBase: num, ssRate: num, medicareRate: num, addlMedicareRate: num }),
  safeHarbor: z.object({ agiThreshold: num, highMultiplier: num, normalMultiplier: num }),
});
const classificationUpdate = z.object({
  transactionId: id, categoryId: id.nullish(), merchantId: id.nullish(),
  contactId: id.nullish(), why: nullableText.optional(), reason: str.optional(),
});
const syncSummary = z.object({
  itemCount: int, okCount: int, failCount: int, pendingCount: int, skipped: bool,
  results: z.object({
    id, institutionName: str, ok: bool, status: str, coalesced: bool.optional(),
    flagged: int.optional(), added: int.optional(), modified: int.optional(), removed: int.optional(),
    refreshed: bool.optional(), refreshSkipped: nullableText.optional(), error: str.optional(),
  }).array(),
});
const reviewSummary = { checked: int, clearedCount: int, skipped: int };
const coachPayloads = {
  budget_gap: z.looseObject({
    year: int, month: int, categoryId: id, cashPlan: num, cashPlanCents: int,
    previousCashPlan: num, previousCashPlanCents: int, applied: bool,
  }).partial(),
  savings: z.looseObject({ current: num, currentCents: int, median: num, medianCents: int }).partial(),
  category_suggest: z.looseObject({
    updates: classificationUpdate.array(), appliedIds: id.array(), skipped: id.array(), reviewIds: id.array(), applied: bool,
  }).partial(),
  run_summary: z.looseObject({
    inboxCount: int, applied: int, proposed: int, months: yearMonth.array(), ...reviewSummary,
    sync: syncSummary,
    dedupe: z.object({ checked: int, collapsedCount: int, flaggedCount: int }),
    categorize: z.object({ inboxCount: int, appliedCount: int, insightId: id }),
    billDetect: z.object({ checked: int, suggestedCount: int, clusterCount: int }),
    billMatch: z.object({ checked: int, matchedCount: int, matches: z.object({ transactionId: id, billId: id }).array() }),
    transfers: z.object({ checked: int, pairedCount: int, pairIds: id.array(), flaggedCount: int }),
    reconcile: z.object({ ...reviewSummary, varianceInsights: id.array().length(0), insightId: id }),
  }).partial(),
  tax_rates_proposed: z.looseObject({
    year: int,
    sources: z.object({
      id, jurisdiction: z.enum(["federal", "CA", "CO", "NY", "NYC"]), label: str, url: str,
      status: z.enum(["unchanged", "proposed", "unavailable", "needs_manual", "available_unparsed"]),
      httpStatus: int.optional(), excerptHash: str.optional(), note: str.optional(),
    }).array(),
    candidate: taxTables,
  }).partial(),
};
const insightBase = z.object({
  id, title: str, body: str, confidence: num, status: z.enum(["proposed", "applied"]),
  createdAt: timestamp, createdAtLabel: str, category: categoryKey.nullable(),
});
const coachPayload = z.object({
  insights: z.discriminatedUnion("kind", Object.entries(coachPayloads).map(([kind, payload]) =>
    insightBase.extend({ kind: z.literal(kind), payload }))).array(),
});
const coachAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("dismiss"), id }),
  z.object({ action: z.literal("run_analysis") }),
  z.object({ action: z.literal("message"), message: str.optional() })
    .describe("Recognized by the endpoint but unavailable; returns HTTP 400."),
]);
const coachActionResult = z.discriminatedUnion("action", [
  z.object({ ok: z.literal(true), action: z.literal("dismiss") }),
  z.object({ ok: z.literal(true), action: z.literal("run_analysis"), runId: str, insightCount: int }),
]);
const coachActionError = z.object({
  error: str, ok: z.literal(false).optional().describe("Present when a parsed action is rejected."),
});

export function registerContracts(registry) {
  // The caller installs zod-to-openapi after the static imports have run.
  const component = (name, schema) => registry.register(name, z.object(schema.shape));
  const future = component("V1FuturePlan", futurePayload);
  const categories = component("V1Categories", categoriesPayload);
  const categoriesCreated = component("V1CategoriesCreated", created(categoriesPayload));
  const entityList = component("V1Entities", entitiesPayload);
  const bills = component("V1Bills", billsPayload);
  const home = component("V1Home", homeDetail);
  const vehicle = component("V1Vehicle", vehicleDetail);
  const homeMutationResult = z.union([home, z.null()]);
  const vehicleMutationResult = z.union([vehicle, z.null()]);
  const planResult = component("V1HealthPlanResult", healthPlanResult);
  const unauthorized = error("No valid Pearl session");

  function register(tag, method, path, operationId, summary, schema, options = {}) {
    const {
      status = 200, params, query, input, description, failures = {},
      success = json(summary, schema),
    } = options;
    registry.registerPath({
      method,
      path: `/api/v1${path}`,
      operationId,
      tags: [tag],
      summary,
      ...(description ? { description } : {}),
      security: signedIn,
      ...(params || query || input ? {
        request: {
          ...(params ? { params } : {}),
          ...(query ? { query } : {}),
          ...(input ? { body: body(input) } : {}),
        },
      } : {}),
      responses: { [status]: success, 401: unauthorized, ...failures },
    });
  }

  const accountsTag = "Accounts and reconciliation";
  register(accountsTag, "get", "/accounts", "listV1Accounts", "List register accounts and connected feeds", accountsPayload);
  register(accountsTag, "post", "/accounts/{id}/reconcile", "reconcileV1AccountTransactions", "Update transaction review status", reconcileResult, {
    params: idParams, input: reconcileInput,
    description: "Supply false to undo review. Unknown, ineligible, or already reviewed rows can be skipped; this does not close an account statement.",
    failures: { 400: error("Transaction IDs are missing or the review update failed") },
  });
  register(accountsTag, "get", "/accounts/{id}/statements", "getV1AccountStatements", "List account statements or get one statement", undefined, {
    params: idParams, query: z.object({ statementId: id.optional() }),
    success: statementResponse("Statement list when statementId is omitted; statement detail otherwise", z.union([statementList, statementDetail])),
    failures: {
      400: error("Statement totals exceed the supported cent range"),
      404: error("Account or statement not found"),
      500: error("Could not access statements"),
    },
  });
  register(accountsTag, "post", "/accounts/{id}/statements", "changeV1AccountStatement", "Preview a statement CSV or change a statement", undefined, {
    params: idParams, input: statementRequest,
    description: "Preview checks and returns the CSV rows without writing. Create returns the new ID. Edit, match, unmatch, close, and reopen require the current statement revision. Periods must end on or after their start date; CSVs can contain up to 5,000 posted lines.",
    success: statementResponse("Preview rows or the ID of the created or changed statement", z.union([z.object({ rows: statementLine.array() }), idResult])),
    failures: {
      400: error("Invalid statement action, CSV, period, or match"),
      404: error("Account or statement not found"),
      409: error("Overlapping period, stale revision, or conflicting statement or transaction state"),
      413: error("Declared request content length exceeds 2,000,000 bytes"),
      500: error("Could not access statements"),
    },
  });
  register(accountsTag, "get", "/accounts/{id}/uncleared", "listV1UnclearedTransactions", "List posted transactions awaiting review", unclearedTransactions, {
    params: idParams, query: z.object({ cursor: cursor.optional() }),
    description: "Returns up to 100 uncleared transactions at a time. Recent register activity is populated only on the first page.",
    failures: { 400: error("Invalid review cursor") },
  });

  const transactionsTag = "Transactions";
  register(transactionsTag, "get", "/transactions", "listV1Transactions", "List transactions in the register", transactionsList, {
    query: transactionQuery,
  });
  register(transactionsTag, "post", "/transactions", "createV1Transaction", "Create a manual transaction", idResult, {
    status: 201, input: manualTransaction, failures: { 400: error("Invalid transaction or unavailable account") },
  });
  register(transactionsTag, "patch", "/transactions/{id}", "updateV1Transaction", "Edit a transaction", z.object({ item: transactionDetail }), {
    params: idParams, input: transactionEdit,
    description: "Setting a counterparty marks a transfer. Merchant default changes and review changes require the latest revision.",
    failures: {
      400: error("Invalid edit, unavailable transaction or related record, or transaction cannot be reviewed"),
      404: error("No transaction detail returned after the update"),
      409: error("Required revision is missing or the transaction changed or was removed"),
    },
  });

  const billsTag = "Bills";
  register(billsTag, "get", "/bills", "listV1Bills", "List bills and bill categories", bills, {
    query: z.object({ includeInactive: str.optional().describe("Set to `1` to include inactive bills.") }),
  });
  register(billsTag, "post", "/bills", "createV1Bill", "Create a bill and return the refreshed active bill list", created(billsPayload), {
    status: 201, input: billInput, failures: { 400: error("Invalid bill, inactive category, or create failed") },
  });
  register(billsTag, "patch", "/bills/{id}", "updateV1Bill", "Update a bill and return the refreshed active bill list", bills, {
    params: idParams, input: billEdit, failures: { 400: error("Invalid bill update or bill or category unavailable") },
  });
  register(billsTag, "post", "/bill-suggestions/{id}", "resolveV1BillSuggestion", "Accept, dismiss, skip, or edit a bill suggestion", billSuggestionResult, {
    params: idParams, input: billSuggestionInput,
    description: "Accept returns the new bill, the resolved suggestion ID and the linked transaction count. Other actions return the resolved suggestion ID.",
    failures: { 400: error("Invalid action, stale suggestion, or bill could not be created") },
  });

  const booksTag = "Chart of accounts";
  register(booksTag, "get", "/categories", "listV1Categories", "List category groups and current-month actuals", categories);
  register(booksTag, "post", "/categories", "createV1CategoryOrGroup", "Create a category or category group", categoriesCreated, {
    status: 201, input: createCategoryOrGroup, failures: { 400: error("Invalid category or group, or create failed") },
  });
  register(booksTag, "patch", "/categories/{id}", "updateV1Category", "Rename or archive a category", categories, {
    params: idParams, input: z.object({ name: nonBlank.optional(), isArchived: bool.optional() }),
    failures: { 400: error("Invalid category update or category unavailable") },
  });
  register(booksTag, "post", "/categories/groups", "createV1CategoryGroup", "Create a category group", categoriesCreated, {
    status: 201, input: createGroup, failures: { 400: error("Invalid category group or create failed") },
  });
  register(booksTag, "patch", "/categories/groups/{id}", "updateV1CategoryGroup", "Update a category group's name or code", categories, {
    params: idParams, input: z.union([
      z.object({ name: nonBlank, code: nullableText.optional() }),
      z.object({ name: nonBlank.optional(), code: nullableText }),
    ]),
    failures: { 400: error("Invalid or empty group update, or group unavailable") },
  });
  register(booksTag, "get", "/entities", "listV1Entities", "List entities with equity and ownership", entityList);
  register(booksTag, "post", "/entities", "createV1Entity", "Create an entity and return the refreshed list", created(entitiesPayload), {
    status: 201,
    input: entityFields.extend({ ownerId: id.nullish(), percent: num.optional().describe("Ownership percentage; defaults to 100 when an owner is supplied.") }),
    failures: { 400: error("Invalid entity or create failed") },
  });
  register(booksTag, "patch", "/entities/{id}", "updateV1Entity", "Update an entity and return the refreshed list", entityList, {
    params: idParams, input: entityFields.partial(), failures: { 400: error("Invalid entity update or entity unavailable") },
  });

  const reportsTag = "Financial reports";
  register(reportsTag, "get", "/summary", "getV1Summary", "Get the signed-in user's financial summary", summaryPayload);
  register(reportsTag, "get", "/balance-sheet", "getV1BalanceSheet", "Get net worth, assets and liabilities", balanceSheet, {
    query: z.object({ year: yearQuery.optional() }),
  });
  register(reportsTag, "get", "/income-statement", "getV1IncomeStatement", "Get a cash-basis income statement", incomeStatement, {
    query: incomeQuery,
    description: "Supports month, quarter, year-to-date, and custom periods. Custom periods require both boundaries; otherwise the handler uses a month.",
  });

  const planningTag = "Financial planning";
  register(planningTag, "get", "/future", "getV1FuturePlan", "Get the future plan, projection, and upcoming expenses", future);
  register(planningTag, "put", "/future", "saveV1FuturePlan", "Save future plan settings and recompute the forecast", future, {
    input: futureInput, description: "Omitted settings keep their current values.",
    failures: { 400: error("Invalid future plan or save failed") },
  });
  register(planningTag, "patch", "/future", "patchV1FuturePlan", "Update future plan settings and recompute the forecast", future, {
    input: futureInput, description: "Same update semantics as PUT; omitted settings keep their current values.",
    failures: { 400: error("Invalid future plan or update failed") },
  });
  register(planningTag, "get", "/money-goals", "listV1MoneyGoals", "List active and inactive money goals", goalsPayload);
  register(planningTag, "post", "/money-goals", "createV1MoneyGoal", "Create a money goal and return the refreshed list", created(goalsPayload), {
    status: 201, input: goalInput, failures: { 400: error("Invalid goal or create failed") },
  });
  register(planningTag, "patch", "/money-goals/{id}", "updateV1MoneyGoal", "Update a money goal", z.object({ goal }), {
    params: idParams, input: goalEdit, failures: { 400: error("Invalid goal update or goal unavailable") },
  });

  const lifestyleTag = "Lifestyle";
  register(lifestyleTag, "get", "/documents", "listV1PersonalDocuments", "List personal documents and renewal counts", documentPayload);
  register(lifestyleTag, "get", "/lifestyle", "getV1Lifestyle", "Get monthly lifestyle spending and plans", lifestylePayload, {
    query: z.object({ ...scopeQuery, year: yearQuery.optional(), month: monthQuery.optional() }),
  });
  register(lifestyleTag, "get", "/homes", "listV1Homes", "List homes and their monthly plans", homesPayload);
  register(lifestyleTag, "post", "/homes", "createV1Home", "Create a home and return its detail", homeMutationResult, {
    status: 201, input: homeInput, failures: { 400: error("Invalid home or create failed") },
  });
  register(lifestyleTag, "get", "/homes/{id}", "getV1Home", "Get a home and its cost lines", home, {
    params: idParams, failures: { 404: error("Home not found") },
  });
  register(lifestyleTag, "patch", "/homes/{id}", "updateV1Home", "Update a home and return its detail", homeMutationResult, {
    params: idParams, input: homeEdit, failures: { 400: error("Invalid home update or home unavailable") },
  });
  register(lifestyleTag, "patch", "/homes/{id}/lines/{lineId}", "updateV1HomeLine", "Update a home cost line and return the home's detail", homeMutationResult, {
    params: z.object({ id, lineId: id }), input: homeLineEdit,
    failures: { 400: error("Invalid cost-line update or line not found for the home") },
  });
  register(lifestyleTag, "get", "/vehicles", "listV1Vehicles", "List vehicles and their monthly plans", vehiclesPayload);
  register(lifestyleTag, "post", "/vehicles", "createV1Vehicle", "Create a vehicle and return its detail", vehicleMutationResult, {
    status: 201, input: vehicleInput, failures: { 400: error("Invalid vehicle or create failed") },
  });
  register(lifestyleTag, "get", "/vehicles/{id}", "getV1Vehicle", "Get a vehicle and its cost lines", vehicle, {
    params: idParams, failures: { 404: error("Vehicle not found") },
  });
  register(lifestyleTag, "patch", "/vehicles/{id}", "updateV1Vehicle", "Update a vehicle and return its detail", vehicleMutationResult, {
    params: idParams, input: vehicleEdit, failures: { 400: error("Invalid vehicle update or vehicle unavailable") },
  });
  register(lifestyleTag, "get", "/trips", "listV1Trips", "List trips with budgets and actual spending", tripsPayload);
  register(lifestyleTag, "get", "/trips/{idOrSlug}", "getV1Trip", "Get a trip, its legs, budget, and itinerary", tripDetail, {
    params: z.object({ idOrSlug: id.describe("Trip ID or slug.") }), failures: { 404: error("Trip not found") },
  });

  const healthTag = "Health expenses";
  register(healthTag, "get", "/health", "getV1HealthExpenses", "Get health plans and spending", healthPayload, {
    query: z.object({ year: yearQuery.optional() }),
  });
  register(healthTag, "post", "/health/plans", "createV1HealthPlan", "Create a health plan", planResult, {
    status: 201, input: healthPlanInput, failures: { 400: error("Invalid health plan or create failed") },
  });
  register(healthTag, "patch", "/health/plans/{id}", "updateV1HealthPlan", "Update a health plan", planResult, {
    params: idParams, input: healthPlanEdit, failures: { 400: error("Invalid health plan update or plan unavailable") },
  });

  register("Coach", "get", "/coach", "listV1CoachInsights", "List proposed and applied Coach insights", coachPayload, {
    query: z.object({ limit: int.default(20) }),
  });
  register("Coach", "post", "/coach", "runV1CoachAction", "Dismiss a Coach insight or run analysis", coachActionResult, {
    input: coachAction,
    failures: { 400: json("Invalid JSON, missing action or insight ID, unsupported chat, or unknown action", coachActionError) },
  });
}
