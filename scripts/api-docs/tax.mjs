import { z } from "zod";
import { formKind, lineFields, taxYear } from "../../lib/finance/tax/document-review.ts";
import { TAX_CHARACTER_LABELS, TAX_INCOME_KIND_LABELS } from "../../lib/finance/tax/income-kinds.ts";
import { BUSINESS_EXPENSE_CATEGORIES } from "../../lib/finance/tax/types.ts";
import { body, error, id, json, signedIn, text } from "./schema.mjs";

const str = z.string();
const num = z.number();
const int = z.number().int();
const bool = z.boolean();
const date = z.iso.date();
const instant = z.iso.datetime();
const nonnegInt = int.nonnegative();
const nullableString = str.nullable();
const nullableNumber = num.nullable();
const ok = z.object({ ok: z.literal(true) });
const okYear = ok.extend({ year: int });
const okId = ok.extend({ id });
const datesOrEmpty = z.union([instant, z.literal("")]);

const inputId = str.trim().min(1).max(160);
const amountLimit = 999_999_999_999.99;
const money = num.min(-amountLimit).max(amountLimit).multipleOf(0.01);
const positive = num.nonnegative().max(amountLimit).multipleOf(0.01);
const notes = str.max(2000).nullish();
const filingStatus = z.enum(["single", "mfj", "mfs", "hoh"]);
const stateCodes = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY";
const statePattern = stateCodes.replace(/[A-Z]/g, (c) => `[${c}${c.toLowerCase()}]`).replaceAll(" ", "|");
const stateCode = str.regex(new RegExp(`^\\s*(?:${statePattern})\\s*$`))
  .describe("US state code or DC; case-insensitive, trimmed and normalized to uppercase.");
const deductionMethod = z.enum(["standard", "itemize"]);
const term = z.enum(["short", "long"]);
const yesNo = z.union([bool, z.enum(["yes", "no"])]);
const jurisdiction = z.enum(["federal", "CA", "NY", "NYC", "CO"]);
const taxCharacter = z.enum(Object.keys(TAX_CHARACTER_LABELS));
const incomeKind = z.enum(Object.keys(TAX_INCOME_KIND_LABELS));
const expenseCategory = z.enum(BUSINESS_EXPENSE_CATEGORIES.map(({ id }) => id));
const yearText = str.regex(/^\d{4}$/).describe("Four-digit tax year, 2018 through next calendar year.");
const requiredYearQuery = { query: z.object({ year: yearText }) };
const optionalYearQuery = {
  query: z.object({
    year: z.union([yearText, z.literal("")]).optional()
      .describe("2018 through next calendar year. Omit or leave empty for the default filing-season year."),
  }),
};

const cacheControl = { schema: { type: "string", const: "private, no-store" } };
const privateHeaders = {
  "Cache-Control": cacheControl,
  "X-Content-Type-Options": { schema: { type: "string", const: "nosniff" } },
};
const unauthorized = error("No valid Pearl session");
const taxErrors = (invalid, conflict) => ({
  400: error(invalid),
  ...(conflict && { 409: error(conflict) }),
  500: error("Tax inputs are unavailable"),
});
const privateJson = (description, schema) => ({
  ...json(description, schema),
  headers: { "Cache-Control": cacheControl },
});
const docErrors = (invalid) => ({
  400: { ...error(invalid), headers: privateHeaders },
  500: { ...error("Unable to process tax documents"), headers: privateHeaders },
});
const wrappedDocument = ok.extend({ documentId: id });
const documentParams = z.object({ id: id.describe("Tax document ID") });

const entity = z.object({ id, name: str, taxClass: z.enum(["individual", "disregarded"]) });
const activityFields = z.object({
  id, entityId: id, label: str, formType: str, taxCharacter: str, profit: num,
  grossReceipts: nullableNumber, expenses: nullableNumber, ssWages: nullableNumber,
  medicareWages: nullableNumber, qbiAmount: nullableNumber,
});
const activityRow = activityFields.extend({ year: int, userId: id, notes: nullableString });
const activityInputRow = activityFields.extend({ posted: bool });
const commonSale = z.object({ id, proceeds: nullableNumber, basis: nullableNumber, term: nullableString });
const expenseRow = z.object({ activityId: id, category: str, amount: num });
const categories = z.array(z.object({ id: expenseCategory, label: str }));
const expenseSnapshot = z.object({
  year: int, reviewedAt: instant.nullable(), activities: z.array(activityInputRow), categories,
  expenses: z.array(expenseRow.extend({ amountLabel: str })),
});

const yearFlags = {
  hasW2: bool.nullable(), hasSelfEmployment: bool.nullable(), hasInvestments: bool.nullable(),
  hasRental: bool.nullable(), hasK1: bool.nullable(),
};
const yearAmounts = {
  priorYearAgi: nullableNumber, priorYearStateAgi: nullableNumber,
  priorYearFederalTax: num, priorYearStateTax: num, priorYearLocalTax: num,
  withholdingFederalYtd: num, withholdingStateYtd: num, withholdingLocalYtd: num,
};
const summaryYearProfile = z.object({
  year: int, filingStatus: filingStatus.nullable(), residentState: nullableString, residentLocality: nullableString,
  partYearResident: bool, hasDependents: bool, deductionMethod, ...yearFlags, ...yearAmounts,
  businessExpensesReviewedAt: instant.nullable(), returnFiledAt: date.nullable(),
});
const setupSnapshot = z.object({
  year: int,
  profile: summaryYearProfile.extend({
    returnFiledAt: instant.nullable(), priorYearCaTax: num, withholdingCaYtd: num, notes: nullableString,
  }),
  entities: z.array(entity), expenses: z.array(expenseRow), categories,
  activities: z.array(activityInputRow),
  gains: z.array(commonSale.extend({ description: str, proceeds: num, basis: num, term: str, date: date.nullable(), posted: bool })),
  sales: z.array(commonSale.extend({ date: instant, amount: num })),
  agiSupported: bool, withholding: z.record(str, num).describe("Committed USD totals by withholding jurisdiction."),
  revision: str.regex(/^[0-9a-f]{64}$/),
});

const identityFields = ["legalName", "occupation", "addressLine1", "addressLine2", "city",
  "state", "zip", "phone", "spouseLegalName", "notes"];
const identityShape = (schema) => Object.fromEntries(identityFields.map((key) => [key, schema]));
const lastFour = str.regex(/^\d{4}$/).nullable();
const identityResponse = z.object({
  profile: z.object({
    filingStatus: str, residentState: str, ...identityShape(nullableString),
    hasSsn: bool, ssnLast4: lastFour, hasSpouseSsn: bool, spouseSsnLast4: lastFour,
  }),
});

const paymentBase = z.object({ id, date, amount: num });
const paymentLedger = z.object({
  payments: z.array(paymentBase.extend({ jurisdiction: str, transactionId: id.nullable(), changed: bool })),
  candidates: z.array(paymentBase.extend({ account: str, memo: str })),
});
const withholding = z.object({ code: str, before: num, after: num });
const storedLine = z.object({
  id, documentId: id, status: str, target: str, taxCharacter: nullableString, label: nullableString,
  amount: nullableNumber, ssWages: nullableNumber, medicareWages: nullableNumber, proceeds: nullableNumber,
  basis: nullableNumber, term: nullableString, date: date.nullable(), entityId: id.nullable(),
  sourceBox: nullableString, committedActivityId: id.nullable(), committedCapitalGainId: id.nullable(),
  amountLabel: nullableString,
});
const filingReview = z.object({
  year: int, entities: z.array(entity), checklist: z.array(str),
  brokerageAccounts: z.array(z.object({ id, name: str, entityId: id })),
  documents: z.array(z.object({
    id, year: int, entityId: id.nullable(), accountId: id.nullable(), detectedYear: int.nullable(),
    revision: nonnegInt, status: str, fileName: str, formKind: str, payerName: nullableString,
    error: nullableString, createdAt: str.describe("Database timestamp as returned by the document query."),
    canReopen: bool, manual: bool, withholding: z.array(withholding), lines: z.array(storedLine),
  })),
});
const uploadReceipt = z.object({ id, duplicate: bool });

const season = z.enum(["original", "extension", "planning"]);
const selectableYears = z.array(int);
const calendarYears = z.object({ planningYear: int, filingYear: int });
const yearsResponse = calendarYears.extend({ years: selectableYears, current: int, season, dataYears: selectableYears });
const planningAmounts = z.object({
  liability: num, withholding: num, paidEstimates: num, otherPayments: num, balanceDue: num, refund: num,
  safeHarbor: num, safeHarborRemaining: num, monthlySetAside: num,
});
const planning = calendarYears.extend({
  year: int, asOf: date, status: z.enum(["estimate", "partial", "incomplete", "unsupported"]),
  totals: planningAmounts.nullable(),
  jurisdictions: z.array(planningAmounts.extend({
    jurisdiction, safeHarborBasis: z.enum(["current_year", "prior_year", "below_threshold"]),
  })),
  installments: z.array(z.object({
    jurisdiction, quarter: int, dueDate: date, amount: num, credited: num, remaining: num,
    shortfallAtDeadline: nullableNumber, status: z.enum(["covered", "overdue", "due_today", "upcoming"]),
  })),
  missingInputs: z.array(str), assumptions: z.array(str),
  sources: z.array(z.object({ jurisdiction, label: str, url: str })),
});
const labeledTotals = z.object({ federal: num, state: num, total: num, federalLabel: str, stateLabel: str, totalLabel: str });
const kindBreakdown = z.object({ kind: incomeKind, label: str, income: num, incomeLabel: str, tax: num, taxLabel: str });
const summary = z.object({
  year: int, years: selectableYears, season, planning, hasParams: bool, paramsHint: nullableString,
  liability: labeledTotals.extend({ local: num, localLabel: str, safeHarborFederal: num, safeHarborFederalLabel: str }).nullable(),
  quarterly: labeledTotals.nullable(), remaining: labeledTotals.nullable(),
  fileDue: datesOrEmpty, fileDueLabel: str, extensionDue: datesOrEmpty, extensionDueLabel: str,
  dues: z.array(z.object({ quarter: int, label: str, federal: instant, state: instant, federalLabel: str, stateLabel: str })),
  returnFiledAt: date.nullable(), yearProfile: summaryYearProfile,
  filer: z.object({
    filingStatus: str, residentState: str, ...identityShape(str),
    ssnLast4: str.describe("Masked SSN or an empty string."), spouseSsnLast4: str.describe("Masked SSN or an empty string."),
  }),
  activities: z.array(activityFields.pick({ id: true, label: true, formType: true, taxCharacter: true, profit: true, entityId: true })
    .extend({ profitLabel: str, entityName: nullableString })),
  events: z.array(z.object({
    id, type: str, jurisdiction: nullableString, date: instant.nullable(), dateLabel: nullableString,
    amount: num, amountLabel: str, notes: nullableString,
  })),
  limitations: z.array(str), notes: z.array(str), byKind: z.array(kindBreakdown),
  byCharacter: z.array(kindBreakdown.extend({ character: taxCharacter, kindLabel: str })),
  owedCurve: z.array(z.object({
    month: int, label: str, expectedTotal: num, expectedTotalLabel: str,
    stacks: z.array(z.object({ kind: incomeKind, label: str, amount: num, amountLabel: str })),
  })),
});
const blankForms = z.object({
  year: int, blanks: z.array(z.object({ form: str, fileName: str, present: bool, path: nullableString, fetchable: bool })),
});

export function registerContracts(registry) {
  const add = (method, path, domain, summary, description, request, responses) => registry.registerPath({
    method, path: `/api/v1/tax${path}`, tags: [`Tax · ${domain}`], summary, description, security: signedIn,
    ...(request && { request }), responses: { 401: unauthorized, ...responses },
  });
  const revalidated = "On success, revalidates the Finances, Taxes, and home pages.";
  const input = (method, path, domain, title, description, request, result, invalid, conflict) =>
    add(method, path, domain, title, method === "get" ? description : `${description} ${revalidated}`, request, {
      200: privateJson("Tax inputs", result), ...taxErrors(invalid, conflict),
    });
  const doc = (method, path, title, description, request, success, result, invalid, byId = false) =>
    add(method, path, "Documents", title, method === "get" ? description : `${description} ${revalidated}`,
      { ...(byId && { params: documentParams }), ...request }, {
        200: { ...json(success, result), headers: privateHeaders }, ...docErrors(invalid),
      });

  // The runtime validator transforms both wire forms to a number. Preserve both in OpenAPI.
  const inputYear = taxYear.clone().openapi({
    anyOf: [{ type: "integer", minimum: 2018 }, { type: "string", pattern: "^\\d{4}$" }],
    description: "Tax year from 2018 through next calendar year, as a number or four-digit string.",
  });
  const revision = z.object({
    year: inputYear,
    revision: str.optional().describe("Opaque revision from year setup. If supplied, it must still match."),
  });
  const stale = "Tax inputs changed since the caller last read them";

  input("get", "/year-setup", "Inputs", "Read the annual tax inputs",
    "Returns the annual profile, filing entities, income, gains, legacy sales, expense items, and posted withholding. A missing profile is returned as an unsaved blank snapshot. Use the revision for guarded writes.",
    requiredYearQuery, setupSnapshot, "Missing or invalid year");
  input("put", "/year-setup", "Inputs", "Save annual tax setup",
    "Updates only supplied annual fields. The resulting profile needs a filing status and state; NYC requires NY. Filed returns must be reopened first. Amounts must account for posted withholding; a state change may require reconfirming prior tax, AGI and withholding.",
    { body: body(revision.extend({
      filingStatus: filingStatus.optional(), residentState: stateCode.optional(),
      residentLocality: z.enum(["NYC", ""]).nullish(),
      partYearResident: yesNo.optional(), hasDependents: yesNo.optional(),
      hasW2: yesNo.nullish(), hasSelfEmployment: yesNo.nullish(), hasInvestments: yesNo.nullish(),
      hasRental: yesNo.nullish(), hasK1: yesNo.nullish(), deductionMethod: deductionMethod.optional(),
      priorYearAgi: money.nullish(), priorYearStateAgi: money.nullish(),
      priorYearFederalTax: positive.optional(), priorYearStateTax: positive.optional(), priorYearLocalTax: positive.optional(),
      withholdingFederalYtd: positive.optional(), withholdingStateYtd: positive.optional(), withholdingLocalYtd: positive.optional(),
      priorYearCaTax: positive.optional().describe("Legacy CA-only alias for priorYearStateTax."),
      withholdingCaYtd: positive.optional().describe("Legacy CA-only alias for withholdingStateYtd."),
    })) }, okYear, "Invalid setup or withholding inputs, unsupported AGI storage, or already filed", stale);
  input("patch", "/year-setup", "Inputs", "Set or clear the filing date",
    "Sets the actual filing date (after the tax year and no later than today in the resident timezone). Send null to clear filed status and allow corrections.",
    { body: body(revision.extend({ returnFiledAt: date.nullable() }).strict()) }, okYear, "Invalid filing date or incomplete year setup", stale);

  input("post", "/activity", "Inputs", "Create or update a manual income activity",
    "Omit id to create an activity. The filing entity and character determine the form. W-2 wages require an individual and Social Security and Medicare wage amounts, including zero. For Schedule C, supplied gross receipts less deductions determine profit. A Schedule C change clears expense review. Posted entries must be corrected at the source, and similar income can require explicit confirmation.",
    { body: body(revision.extend({
      id: inputId.optional(), entityId: inputId, label: inputId, taxCharacter,
      formType: str.optional().describe("If nonempty, must match the form implied by taxCharacter."),
      profit: money.optional(), grossReceipts: positive.nullish(), expenses: positive.nullish(),
      ssWages: positive.nullish(), medicareWages: positive.nullish(), qbiAmount: money.nullish(),
      notes, confirmSeparateIncome: bool.optional(),
    }).strict()) }, ok.extend({ activity: activityRow }),
    "Invalid activity or entity, incomplete year setup, posted source, or already filed",
    "Stale revision, duplicate source, or separate-income confirmation required");
  input("delete", "/activity", "Inputs", "Remove a manual income activity",
    "Deletes a non-posted activity for the specified filing entity and year after deductions have been cleared. Removing a Schedule C activity clears expense review.",
    { body: body(revision.extend({ id: inputId, entityId: inputId }).required()) },
    ok, "Invalid activity or entity, deductions remain, incomplete year setup, or already filed", stale);

  input("get", "/business-expenses", "Inputs", "List Schedule C expenses",
    "Returns Schedule C activities, the expense category catalog, itemized amounts, and the annual review timestamp.",
    requiredYearQuery, expenseSnapshot, "Missing or invalid year");
  input("put", "/business-expenses", "Inputs", "Save itemized Schedule C expenses",
    "Updates the supplied categories only; use zero to clear a category. Gross receipts must already be recorded. Itemization may require confirmation to replace an existing total. Recalculates expenses and profit (meals are 50% deductible) and clears the review timestamp.",
    { body: body(revision.extend({
      activityId: inputId, entityId: inputId.optional(), replaceTotal: bool.optional(),
      amounts: z.strictObject(Object.fromEntries(expenseCategory.options.map((key) => [key, positive.optional()])))
        .openapi({ minProperties: 1 }),
    }).strict()) }, expenseSnapshot, "Invalid categories, business or entity, missing gross receipts, confirmation required, or year not editable", stale);
  input("post", "/business-expenses/reviewed", "Inputs", "Set or clear business expense review",
    "Marks Schedule C expenses reviewed (the default) after checking that each business has a filing entity. Send false to clear the review timestamp.",
    { body: body(revision.extend({ reviewed: bool.default(true) })) },
    okYear, "No eligible reviewed businesses, incomplete year setup, or already filed", stale);

  input("post", "/capital-gains", "Inputs", "Create or update a manual capital sale",
    "Records proceeds, basis, and holding term on the personal return. Omit id to create a sale. A supplied sale date must be in the tax year. Document postings are corrected at source. Similar sales require confirmation; an exact duplicate is rejected.",
    { body: body(revision.extend({
      id: inputId.optional(), description: inputId, proceeds: positive, basis: positive,
      term, date: date.nullish(), notes, confirmSeparateIncome: bool.optional(),
    }).strict()) }, okId, "Invalid sale, incomplete year setup, posted source, or already filed",
    "Stale revision, duplicate sale, or separate-income confirmation required");
  input("delete", "/capital-gains", "Inputs", "Remove a manual capital sale",
    "Deletes a non-posted sale for the specified year; a document posting must be corrected at its source.",
    { body: body(revision.extend({ id: inputId }).required()) },
    ok, "Invalid or posted sale, incomplete year setup, or already filed", stale);

  add("get", "/profile", "Profile", "Read the taxpayer identity profile",
    "Returns the current identity and mailing details, not a year-specific profile. SSNs are represented by presence flags and up to the last four digits; absent or unreadable values return null.",
    undefined, { 200: json("Taxpayer profile with masked identifiers", identityResponse) });
  const ssn = str.regex(/^\s*(?:\d{3}-?\d{2}-?\d{4})?\s*$/).optional()
    .describe("Nine digits with optional dashes. An empty string leaves the value unchanged.");
  input("put", "/profile", "Profile", "Save the taxpayer identity profile",
    "Updates only supplied identity fields. Blank or null text clears the field. SSN replacements are stored encrypted; a clear flag cannot be combined with a replacement for the same person. Initial setup requires filing status and state. The accepted year field is ignored.",
    { body: body(z.object({
      filingStatus: filingStatus.optional(), residentState: stateCode.optional(),
      ...identityShape(str.trim().max(2000).nullish()),
      ssn, spouseSsn: ssn, clearSsn: bool.optional(), clearSpouseSsn: bool.optional(), year: inputYear.optional(),
    })) }, ok, "Invalid identity fields, missing initial filing status or state, or contradictory SSN instructions");

  const paymentYear = int.min(2018).describe("Tax year from 2018 through next UTC calendar year.");
  add("get", "/events", "Payments", "Read estimated payments and bank candidates",
    "Returns confirmed estimated payments and eligible unmatched bank debits. A changed payment requires review before relying on its match.",
    { query: z.object({ year: paymentYear }) }, {
      200: json("Payment ledger and candidates", paymentLedger), 400: error("Missing or invalid tax year"),
    });
  add("post", "/events", "Payments", "Record a tax payment or deduction event",
    "Records an estimated payment, optionally linked to an eligible bank debit. To link an existing payment, supply matchId together with transactionId. Payment date must be no later than today, from January 1 of the tax year through January 31 of the next. Retirement contributions and health-insurance deductions require a positive amount and a date within the tax year. Security sales are entered through capital gains.",
    { body: body(z.union([
      z.object({
        year: paymentYear, date, type: z.literal("estimated_payment"), jurisdiction,
        amount: num.positive().max(999999999).multipleOf(0.01),
        transactionId: id.optional(), matchId: id.optional(), confirmed: z.literal(true),
      }),
      z.object({
        year: z.union([paymentYear, yearText]), date,
        type: z.enum(["retirement_contribution", "health_insurance_deduction"]),
        amount: num.positive(), jurisdiction: nullableString.optional(), quarter: int.nullish(), notes: nullableString.optional(),
      }),
    ])) }, {
      200: json("Saved event or matched payment ID", okId), 400: error("Invalid event or could not save the record"),
      409: error("Filed year, duplicate payment, or bank match changed or unavailable"),
    });
  add("delete", "/events", "Payments", "Remove a confirmed estimated payment",
    "Deletes only the estimated payment for that ID and year after explicit confirmation. The bank debit is not deleted. Returns zero if no matching payment exists.",
    { body: body(z.object({ id, year: paymentYear, confirmed: z.literal(true) })) }, {
      200: json("Number of estimated payments removed", z.object({ removed: nonnegInt.max(1) })),
      400: error("A payment ID, valid year and explicit confirmation are required"),
      409: error("The return is already marked filed"),
    });

  doc("get", "/documents", "Read the filing document review",
    "Lists documents with their revisions and lines, review status, eligible filing entities and brokerage accounts, proposed withholding changes, and a filing checklist. Does not include original files or their storage URLs.",
    requiredYearQuery, "Filing document review", filingReview, "Missing or invalid year");
  const intake = z.object({
    year: inputYear, entityId: str.trim().min(1), accountId: str.nullish(),
    payerName: str.trim().max(120).optional(), formKind: formKind.default("other"),
  });
  doc("post", "/documents", "Create a manual document or upload a source file",
    "Send JSON for a blank manual draft, or multipart form data to store a private PDF or UTF-8 CSV and request AI extraction. An optional brokerage account must belong to the filing entity. Duplicate requests (same manual requestId or same file bytes for the year) return the existing ID. Duplicate uploads do not re-extract; a new upload may remain available for manual review if extraction is unavailable or fails.",
    { body: { required: true, content: {
      "application/json": { schema: intake.extend({ requestId: z.uuid(), payerName: str.trim().min(1).max(120) }) },
      "multipart/form-data": {
        schema: intake.extend({
          year: yearText, accountId: str.optional(), extract: z.literal("true"),
          file: z.string().openapi({ format: "binary", description: "Nonempty PDF or UTF-8 CSV, up to 4,000,000 bytes." }),
        }),
        encoding: { file: { contentType: "application/pdf, text/csv" } },
      },
    } } }, "Manual intake receipt, or upload receipt with ok: true",
    z.union([uploadReceipt.strict(), uploadReceipt.extend({ ok: z.literal(true) })]),
    "Invalid filing entity, upload or manual fields; private storage may also be unavailable");

  const version = z.object({
    year: inputYear, revision: nonnegInt.describe("Current document revision from the filing review."),
  });
  const review = version.extend({
    ...lineFields.partial().shape,
    entityId: id.optional(), lineId: id.optional(), status: z.enum(["pending", "accepted", "rejected"]).default("pending"),
  }).strict();
  const editDocument = (method, suffix, title, description, schema, result = wrappedDocument, message = "Document updated") =>
    doc(method, `/documents/{id}${suffix}`, title, description, { body: body(schema) }, message, result,
      "Invalid data, document not found for the year, stale revision, or operation not allowed for this document", true);
  editDocument("patch", "", "Assign a tax document to a filing entity",
    "Changes the filing entity on the document and its lines, resets line statuses to pending, and advances the revision. Posted documents must be reopened first. Other review fields are not applied by this operation.",
    review.extend({ entityId: id }));
  editDocument("delete", "", "Reject a tax document",
    "Marks the document and every line rejected without deleting the original file. Posted documents must be reopened first. Only the year and revision affect this operation.",
    review);
  editDocument("post", "/accept-all", "Accept all pending document lines",
    "Validates pending boxes for the assigned filing entity, then marks those boxes accepted. It does not post income, sales, or withholding. Of the review fields, only entityId is consulted when supplied.",
    review);
  editDocument("post", "/lines", "Add a manually entered document line",
    "Adds a box to an unposted document with an assigned filing entity. Amount fields are USD to two decimal places. Pending lines can be incomplete, but accepting a line validates required fields for its target and year.",
    review.omit({ lineId: true }).extend({
      target: lineFields.shape.target, label: lineFields.shape.label, status: z.enum(["pending", "accepted"]).default("pending"),
    }), wrappedDocument.extend({ lineId: id }), "Document updated and new line ID returned");
  editDocument("patch", "/lines", "Edit a document line",
    "Updates the specified box and advances the document revision. Amount fields are USD to two decimal places. Accepted boxes are validated for the target, assigned entity and year. A rejected status changes the status without applying other field edits.",
    review.extend({ lineId: id }));
  editDocument("post", "/commit", "Post the accepted lines on a reviewed tax document",
    "Posts income and capital gains, applies confirmed withholding totals, and clears expense review for any posted Schedule C line. All boxes must be reviewed, setup complete, and the year not filed. Supply the exact withholding changes from review. A repeat on an already posted document returns a zero count, and similar income may return a zero count with a request for confirmation.",
    version.extend({ entityId: id, withholding: z.array(withholding).default([]), confirmSeparateIncome: bool.default(false) }),
    z.union([
      wrappedDocument.extend({ committed: nonnegInt }).strict(),
      wrappedDocument.extend({ committed: z.literal(0), confirmSeparateIncome: z.literal(true) }),
    ]), "Number of posted lines, or a request for separate-income confirmation");
  editDocument("delete", "/commit", "Reopen a posted tax document",
    "Rolls back unchanged postings from the document, restores prior withholding totals, and returns boxes to pending. Reopening Schedule C lines clears expense review. Filing, later edits, or changed withholding can prevent reopening.",
    version);
  editDocument("post", "/reextract", "Run tax document extraction again",
    "Attempts AI extraction from the stored source of an unposted document. Set replaceDraft when existing boxes would be replaced. On an unusable extraction the prior lines are kept; inspect the document status and warning after the request.",
    version.extend({ extract: z.literal(true), replaceDraft: bool.optional() }), okId, "Extraction attempt completed");

  add("post", "/export", "Documents", "Download accountant workpapers",
    "Generates a private Markdown workpaper on demand. Content varies with entries, posted documents, and estimate coverage; it contains the filing checklist, inputs, supporting boxes, and available computations. It is not a filed return and does not include original files, storage handles, or taxpayer identity fields.",
    { body: body(z.strictObject({ year: inputYear, format: z.literal("workpapers") })) }, {
      200: {
        ...text("Accountant workpapers as a UTF-8 Markdown attachment", "text/markdown"),
        headers: {
          ...privateHeaders,
          "Content-Disposition": { schema: { type: "string", pattern: '^attachment; filename="tax-workpapers-\\d{4}\\.md"$' } },
        },
      },
      ...docErrors("Invalid year or format"),
    });
  add("get", "/summary", "Planning", "Read the annual tax planning summary",
    "Returns modeled tax amounts in USD, planning coverage and limitations, installment dates, annual inputs, and chart breakdowns. Computed amounts can be null and chart arrays can be empty when an estimate is unavailable. Omitted or empty year uses the default filing-season year.",
    optionalYearQuery, { 200: json("Annual tax planning summary", summary), 500: error("Invalid year or the summary could not be calculated") });
  add("get", "/years", "Planning", "List selectable tax years",
    "Returns the default year, planning and filing calendar years, current season, and the years with saved tax data.",
    undefined, { 200: json("Tax-year selection", yearsResponse) });

  add("get", "/forms", "Forms", "List blank tax forms",
    "Reports each catalog form and whether its blank file is present on the server. A path is a server-side file location, not a download URL or proof that the blank is valid.",
    optionalYearQuery, {
      200: json("Blank form catalog and local availability", blankForms),
      500: { description: "Invalid year or catalog read failed; unhandled by the route" },
    });
  add("post", "/form-blanks", "Forms", "Fetch official blank tax forms",
    "Attempts to download and cache official blank PDFs for the tax year. Without force it reuses year-matched cached files; force attempts a fresh fetch. The response acknowledges the batch and does not report individual downloads or guarantee their success. Omit year to use the default filing-season year.",
    { body: body(z.object({
      year: z.union([int.min(2018), yearText, z.literal("")]).nullish().describe("2018 through next calendar year, or empty/null for the default."),
      force: bool.optional().describe("Defaults to false."),
    }), false) }, { 200: json("Fetch batch processed", okYear), 400: error("Invalid year or the fetch batch could not run") });
}
