export type BusinessObligationTemplate = {
  readonly kind:
    | "annual_report"
    | "franchise_tax"
    | "estimated_tax"
    | "sales_tax"
    | "payroll"
    | "registered_agent_renewal"
    | "beneficial_ownership"
    | "foreign_qual_renewal"
    | "tax_election"
    | "local_license"
    | "insurance_renewal"
    | "good_standing"
    | "contractor_1099_prep"
    | "contractor_1099_file"
    | "other";
  readonly title: string;
  readonly description?: string;
  readonly recurrence: "one_time" | "annual" | "quarterly" | "monthly";
  /** YYYY-MM-DD or MM-DD (resolved with current year). */
  readonly due: string;
  readonly jurisdiction: string;
};

const FEDERAL: readonly BusinessObligationTemplate[] = [
  {
    kind: "beneficial_ownership",
    title: "FinCEN BOI filing",
    description: "Initial BOI filing and updates on ownership/company changes.",
    recurrence: "one_time",
    due: "01-31",
    jurisdiction: "US",
  },
  {
    kind: "estimated_tax",
    title: "Federal estimated taxes (Q1)",
    recurrence: "quarterly",
    due: "04-15",
    jurisdiction: "US",
  },
  {
    kind: "estimated_tax",
    title: "Federal estimated taxes (Q2)",
    recurrence: "quarterly",
    due: "06-15",
    jurisdiction: "US",
  },
  {
    kind: "estimated_tax",
    title: "Federal estimated taxes (Q3)",
    recurrence: "quarterly",
    due: "09-15",
    jurisdiction: "US",
  },
  {
    kind: "estimated_tax",
    title: "Federal estimated taxes (Q4)",
    recurrence: "quarterly",
    due: "01-15",
    jurisdiction: "US",
  },
  {
    kind: "tax_election",
    title: "S-corp election window (Form 2553)",
    description: "Optional if you elect S-corp treatment.",
    recurrence: "one_time",
    due: "03-15",
    jurisdiction: "US",
  },
  {
    kind: "contractor_1099_prep",
    title: "Prepare contractor 1099 records",
    description: "Confirm W-9s, contractor totals, and missing tax IDs before year-end.",
    recurrence: "annual",
    due: "12-15",
    jurisdiction: "US",
  },
  {
    kind: "contractor_1099_file",
    title: "File contractor 1099 forms",
    description: "Issue and file required 1099 forms with recipients and agencies.",
    recurrence: "annual",
    due: "01-31",
    jurisdiction: "US",
  },
];

const STATE_TEMPLATES: Record<string, readonly BusinessObligationTemplate[]> = {
  CO: [
    {
      kind: "annual_report",
      title: "Colorado periodic report",
      recurrence: "annual",
      due: "03-31",
      jurisdiction: "US-CO",
    },
  ],
  DE: [
    {
      kind: "franchise_tax",
      title: "Delaware annual tax",
      recurrence: "annual",
      due: "06-01",
      jurisdiction: "US-DE",
    },
    {
      kind: "annual_report",
      title: "Delaware annual report",
      recurrence: "annual",
      due: "03-01",
      jurisdiction: "US-DE",
    },
  ],
  CA: [
    {
      kind: "annual_report",
      title: "California Statement of Information",
      recurrence: "annual",
      due: "03-31",
      jurisdiction: "US-CA",
    },
    {
      kind: "franchise_tax",
      title: "California franchise tax",
      recurrence: "annual",
      due: "04-15",
      jurisdiction: "US-CA",
    },
  ],
  WY: [
    {
      kind: "annual_report",
      title: "Wyoming annual report",
      recurrence: "annual",
      due: "03-01",
      jurisdiction: "US-WY",
    },
  ],
};

function toIsoDate(input: string): string {
  const now = new Date();
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
  if (/^\d{2}-\d{2}$/.test(input)) return `${now.getUTCFullYear()}-${input}`;
  return `${now.getUTCFullYear()}-12-31`;
}

export function suggestedObligationsForState(
  formationState: string | null | undefined,
): ReadonlyArray<BusinessObligationTemplate> {
  const key = formationState?.trim().toUpperCase() ?? "";
  const state = STATE_TEMPLATES[key] ?? [];
  const merged = [...FEDERAL, ...state];
  return merged.map((row) => ({
    ...row,
    due: toIsoDate(row.due),
  }));
}

export type BusinessSetupTemplateItem = {
  readonly category: string;
  readonly key: string;
  readonly title: string;
  readonly description?: string;
  readonly sortIndex: number;
};

export const DEFAULT_BUSINESS_SETUP_ITEMS: readonly BusinessSetupTemplateItem[] = [
  { category: "formation", key: "legal_name", title: "Confirm legal name", sortIndex: 10 },
  { category: "formation", key: "state_filing", title: "Complete home-state filing", sortIndex: 20 },
  { category: "formation", key: "ein", title: "Get EIN", sortIndex: 30 },
  { category: "tax_compliance", key: "irs_account", title: "Set up IRS business account", sortIndex: 40 },
  { category: "tax_compliance", key: "state_tax", title: "Set up state tax account", sortIndex: 50 },
  { category: "tax_compliance", key: "estimated_taxes", title: "Review estimated tax cadence", sortIndex: 60 },
  { category: "tax_compliance", key: "contractor_onboarding", title: "Set up contractor onboarding flow", sortIndex: 65 },
  { category: "tax_compliance", key: "w9_collection", title: "Collect W-9s before first contractor payment", sortIndex: 67 },
  { category: "tax_compliance", key: "contractor_1099_workflow", title: "Review annual 1099 readiness workflow", sortIndex: 69 },
  { category: "tax_compliance", key: "sales_tax_nexus", title: "Review sales tax nexus", sortIndex: 70 },
  { category: "foreign", key: "foreign_qualification", title: "Track foreign registrations", sortIndex: 80 },
  { category: "banking", key: "bank_account", title: "Link business bank account", sortIndex: 90 },
  { category: "payments", key: "payment_processor", title: "Set up payment processing", sortIndex: 100 },
  { category: "offerings", key: "services_pricing", title: "Define service offerings and pricing", sortIndex: 110 },
  { category: "brand_web", key: "website_branding", title: "Publish website and branding assets", sortIndex: 120 },
  { category: "domains", key: "domains", title: "Add domain portfolio", sortIndex: 130 },
  { category: "email", key: "email_accounts", title: "Provision business email accounts", sortIndex: 140 },
  { category: "contact", key: "contact_forms", title: "Set up contact forms", sortIndex: 150 },
  { category: "documents", key: "document_vault", title: "Upload formation and tax documents", sortIndex: 160 },
  { category: "insurance", key: "insurance_review", title: "Review GL/E&O insurance coverage", sortIndex: 170 },
  { category: "local_licenses", key: "local_license", title: "Confirm city/county license requirements", sortIndex: 180 },
];
