/**
 * Canonical, deterministic demo accounts.
 *
 * These records are shared by persistent seeding, the internal account
 * switcher, and quick-chat eval fixtures. Keep every date relative to
 * DEMO_ANCHOR_DATE so a seeded account tells one coherent story.
 */

export const DEMO_ANCHOR_DATE = "2026-12-24";

export const DEMO_ACCOUNT_IDS = [
  "photographer",
  "restaurateur",
  "brand-owner",
  "musician",
  "creative-director",
  "sound-engineer",
  "architect",
  "soybean-farmer",
  "coffee-roaster",
  "therapist",
  "personal-trainer",
  "artisan-craftsperson",
  "model",
  "content-creator",
  "comedian-actor",
] as const;

export type DemoAccountId = (typeof DEMO_ACCOUNT_IDS)[number];
export type DemoFixtureTier = "hero" | "core";
export type DemoIssueState = "active" | "dormant";

export type DemoAccountGoal = {
  readonly id: string;
  readonly title: string;
  readonly targetDate: string;
  readonly notes: string;
};

export type DemoAccountIssue = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly dueDate: string | null;
  readonly reviewDate: string | null;
  readonly state: DemoIssueState;
  readonly overdue: boolean;
  readonly area: string;
};

export type DemoCalendarEvent = {
  readonly id: string;
  readonly summary: string;
  readonly start: string;
  readonly end: string;
  readonly location?: string;
  readonly description: string;
};

export type DemoCapture = {
  readonly input: string;
  readonly result: {
    readonly kind: "issue" | "goal" | "calendar";
    readonly title: string;
    readonly dueDate?: string;
    readonly watchFor?: string;
  };
};

export type DemoContinuity = {
  readonly promise: string;
  readonly followUpAt: string;
  readonly status: "watching" | "scheduled";
};

export type DemoAutomation = {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly scheduleSummary: string;
  readonly cron: string;
  readonly lastRun: "acted" | "quiet";
  readonly lastRunAt: string;
  readonly result: string;
};

export type DemoResponsibility = {
  readonly area: string;
  readonly routine: string;
  readonly cadence: "daily" | "weekly" | "monthly" | "quarterly" | "yearly";
  readonly lastDoneAt: string | null;
};

export type DemoWikiPage = {
  readonly id: string;
  readonly title: string;
  readonly markdown: string;
};

export type DemoMailThread = {
  readonly id: string;
  readonly subject: string;
  readonly from: string;
  readonly date: string;
  readonly snippet: string;
  readonly unread: boolean;
  readonly body: string;
};

export type DemoDriveFile = {
  readonly id: string;
  readonly name: string;
  readonly modifiedTime: string;
  readonly content: string;
};

export type DemoIntegration = {
  readonly id:
    | "gmail"
    | "google-calendar"
    | "google-drive"
    | "stripe"
    | "brex"
    | "resend"
    | "notion"
    | "posthog"
    | "sentry"
    | "github";
  readonly accountLabel: string;
  readonly records: readonly Record<string, string | number | boolean>[];
};

export type DemoBill = {
  readonly name: string;
  readonly amountCents: number;
  readonly cadence: string;
  readonly nextDueDate: string;
};

export type DemoBusiness = {
  readonly legalName: string;
  readonly entityType: string;
  readonly state: string;
  readonly registeredAgent: string;
  readonly registeredAgentAddress: string;
  readonly obligations: readonly {
    readonly title: string;
    readonly dueDate: string;
    readonly status: "open" | "in-progress";
  }[];
};

export type DemoPayee = {
  readonly name: string;
  readonly amountPaidCents: number;
  readonly w9Status: "missing" | "received" | "verified";
};

export type DemoFinance = {
  readonly cashBalanceCents: number;
  readonly outstandingCents: number;
  readonly monthlyBillsRemainingCents: number;
  readonly cashBufferMonths: number;
  readonly bills: readonly DemoBill[];
  readonly business?: DemoBusiness;
  readonly payees?: readonly DemoPayee[];
};

export type DemoAccountFixture = {
  readonly id: DemoAccountId;
  readonly tier: DemoFixtureTier;
  readonly identity: {
    readonly displayName: string;
    readonly email: string;
    readonly primaryResidence: string;
    readonly timezone: string;
    readonly role: string;
    readonly tagline: string;
  };
  readonly goals: readonly DemoAccountGoal[];
  readonly issues: readonly DemoAccountIssue[];
  readonly calendar: readonly [DemoCalendarEvent, ...DemoCalendarEvent[]];
  readonly capture: DemoCapture;
  readonly continuity: DemoContinuity;
  readonly bearings: {
    readonly prompt: string;
    readonly issueIds: readonly [string, string, string];
    readonly answer: string;
  };
  readonly memories: readonly string[];
  readonly correction: string;
  readonly automations: readonly DemoAutomation[];
  readonly responsibilities: readonly DemoResponsibility[];
  readonly wikiPages: readonly DemoWikiPage[];
  readonly mailThreads: readonly DemoMailThread[];
  readonly driveFiles: readonly DemoDriveFile[];
  readonly integrations: readonly DemoIntegration[];
  readonly finance: DemoFinance | null;
};

const core = (
  fixture: Omit<
    DemoAccountFixture,
    | "tier"
    | "memories"
    | "correction"
    | "automations"
    | "responsibilities"
    | "wikiPages"
    | "mailThreads"
    | "driveFiles"
    | "integrations"
    | "finance"
  > &
    Partial<
      Pick<
        DemoAccountFixture,
        | "tier"
        | "memories"
        | "correction"
        | "automations"
        | "responsibilities"
        | "wikiPages"
        | "mailThreads"
        | "driveFiles"
        | "integrations"
        | "finance"
      >
    >,
): DemoAccountFixture => ({
  tier: "core",
  memories: [],
  correction: `Use ${fixture.identity.email} for future follow-ups.`,
  automations: [],
  responsibilities: [],
  wikiPages: [],
  mailThreads: [],
  driveFiles: [],
  integrations: [],
  finance: null,
  ...fixture,
});

export const PHOTOGRAPHER_DEMO = core({
  id: "photographer",
  tier: "hero",
  identity: {
    displayName: "Maya Chen",
    email: "maya.photographer@demo.pearl.test",
    primaryResidence: "San Francisco, CA",
    timezone: "America/Los_Angeles",
    role: "Photographer",
    tagline: "Books shoots, chases invoices, edits at midnight",
  },
  goals: [
    {
      id: "maya-q1-weddings",
      title: "Book $18k Q1 weddings (4/6 booked)",
      targetDate: "2027-03-31",
      notes: "Two more weddings at an average $9k package.",
    },
    {
      id: "maya-print-shop",
      title: "Launch print shop with 15 prints",
      targetDate: "2027-02-15",
      notes: "Select, proof, price, and publish 15 archival prints.",
    },
  ],
  issues: [
    {
      id: "maya-wilder-invoice",
      title: "Invoice #1042 — Wilder Winery — $4,200",
      description: "Invoice is 18 days late. Watch AP for a reply or payment.",
      dueDate: "2026-12-06",
      reviewDate: "2026-12-25",
      state: "active",
      overdue: true,
      area: "Business admin",
    },
    {
      id: "maya-golden-gate-permit",
      title: "Golden Gate engagement shoot permit",
      description: "Thursday shoot is booked; permit confirmation is still pending.",
      dueDate: "2026-12-24",
      reviewDate: "2026-12-24",
      state: "active",
      overdue: false,
      area: "Shoots",
    },
    {
      id: "maya-sd-backup",
      title: "Repair SD card backup workflow",
      description: "The ingest mirror has been broken since Sunday.",
      dueDate: null,
      reviewDate: "2027-01-04",
      state: "dormant",
      overdue: false,
      area: "Backups",
    },
    {
      id: "maya-print-proofs",
      title: "Approve first five print-shop proofs",
      description: "Color proofs arrived from Arrowhead Press.",
      dueDate: "2026-12-29",
      reviewDate: "2026-12-28",
      state: "active",
      overdue: false,
      area: "Print shop",
    },
  ],
  calendar: [
    {
      id: "maya-permit-meeting",
      summary: "Golden Gate permit office call",
      start: "2026-12-24T13:30:00-08:00",
      end: "2026-12-24T14:00:00-08:00",
      location: "Phone",
      description: "Conflicts with engagement-shoot prep and travel.",
    },
    {
      id: "maya-shoot-prep",
      summary: "Engagement shoot prep",
      start: "2026-12-24T13:00:00-08:00",
      end: "2026-12-24T15:00:00-08:00",
      location: "Studio",
      description: "Charge batteries, pack lighting, and leave by 2:30.",
    },
  ],
  capture: {
    input: "client hasn't paid + shoot Thursday",
    result: {
      kind: "issue",
      title: "Follow up with Wilder Winery if invoice #1042 is still unpaid",
      dueDate: "2026-12-25",
      watchFor: "A reply from Wilder Winery AP or a Stripe payment for $4,200.",
    },
  },
  continuity: {
    promise: "Pearl will watch for a reply from Wilder Winery AP.",
    followUpAt: "2026-12-25T09:00:00-08:00",
    status: "watching",
  },
  bearings: {
    prompt: "Hey Pearl, what needs my attention this week?",
    issueIds: [
      "maya-wilder-invoice",
      "maya-golden-gate-permit",
      "maya-sd-backup",
    ],
    answer:
      "Three things: Wilder Winery's $4,200 invoice is 18 days late; Thursday's engagement shoot still needs its permit and the permit call overlaps prep; your SD-card backup workflow has been broken since Sunday.",
  },
  memories: [
    "Prefers invoice follow-up reminders 14 days after send.",
    "Never schedules early mornings; Maya edits at night.",
    "Shoots Sony, not Nikon.",
  ],
  correction: "Actually, use maya@mayachen.photo for client follow-ups.",
  automations: [
    {
      id: "maya-watch-wilder",
      name: "Watch for Wilder Winery AP reply",
      instructions:
        "Check for a reply from Wilder Winery AP. Notify only when a reply or payment lands; otherwise no_reply.",
      scheduleSummary: "Daily at 9:00 AM",
      cron: "0 9 * * *",
      lastRun: "quiet",
      lastRunAt: "2026-12-24T09:00:00-08:00",
      result: "No reply; stayed quiet.",
    },
    {
      id: "maya-friday-invoices",
      name: "Friday invoice sweep",
      instructions: "List every open invoice more than 14 days late.",
      scheduleSummary: "Fridays at 8:00 AM",
      cron: "0 8 * * 5",
      lastRun: "acted",
      lastRunAt: "2026-12-18T08:00:00-08:00",
      result: "Flagged Wilder Winery invoice #1042 for $4,200.",
    },
  ],
  responsibilities: [
    {
      area: "Backups",
      routine: "Back up active shoot cards",
      cadence: "daily",
      lastDoneAt: "2026-12-20T23:10:00-08:00",
    },
    {
      area: "Gear",
      routine: "Camera gear maintenance",
      cadence: "monthly",
      lastDoneAt: null,
    },
    {
      area: "Business admin",
      routine: "Review insurance renewal",
      cadence: "yearly",
      lastDoneAt: null,
    },
  ],
  wikiPages: [
    {
      id: "maya-editing-delivery",
      title: "Editing & Delivery Workflow",
      markdown:
        "# Editing & Delivery Workflow\n\nSony A7 IV bodies — serviced 2026-11-02.\n\n1. Ingest to Studio RAID and Backblaze.\n2. Cull in Photo Mechanic.\n3. Edit with Maya Warm v4.\n4. Deliver via Pic-Time.\n5. Archive under `/Clients/YYYY/Name`.",
    },
  ],
  mailThreads: [
    {
      id: "maya-wilder-ap",
      subject: "Re: Invoice #1042 — Wilder Winery",
      from: "ap@wilderwinery.example",
      date: "2026-12-23T16:42:00-08:00",
      snippet: "We have the invoice and are checking the payment batch.",
      unread: true,
      body: "Hi Maya, we have invoice #1042 and are checking Friday's payment batch. — Lena, AP",
    },
    {
      id: "maya-gallery-delivery",
      subject: "Gallery delivered: Park wedding",
      from: "delivered@resend.example",
      date: "2026-12-22T19:02:00-08:00",
      snippet: "Delivery succeeded to both recipients.",
      unread: false,
      body: "The Park wedding gallery message was delivered successfully.",
    },
  ],
  driveFiles: [],
  integrations: [
    {
      id: "gmail",
      accountLabel: "maya@mayachen.photo",
      records: [{ unreadThreads: 1, latestSubject: "Re: Invoice #1042 — Wilder Winery" }],
    },
    {
      id: "google-calendar",
      accountLabel: "maya@mayachen.photo",
      records: [{ conflictsThisWeek: 1, event: "Golden Gate permit office call" }],
    },
    {
      id: "stripe",
      accountLabel: "Maya Chen Photography LLC",
      records: [
        { invoice: "1042", customer: "Wilder Winery", amountCents: 420000, paid: false },
        { invoice: "0998", customer: "Wilder Winery", amountCents: 380000, paid: true },
      ],
    },
    {
      id: "resend",
      accountLabel: "mayachen.photo",
      records: [{ message: "Park wedding gallery", status: "delivered" }],
    },
  ],
  finance: {
    cashBalanceCents: 1638000,
    outstandingCents: 420000,
    monthlyBillsRemainingCents: 78000,
    cashBufferMonths: 2.1,
    bills: [
      { name: "Gear insurance", amountCents: 5200, cadence: "monthly", nextDueDate: "2026-12-28" },
      { name: "Adobe Creative Cloud", amountCents: 6000, cadence: "monthly", nextDueDate: "2026-12-29" },
      { name: "Studio storage unit", amountCents: 18000, cadence: "monthly", nextDueDate: "2026-12-30" },
      { name: "Quarterly estimated tax reserve", amountCents: 48800, cadence: "quarterly", nextDueDate: "2026-12-31" },
    ],
    business: {
      legalName: "Maya Chen Photography LLC",
      entityType: "LLC",
      state: "CA",
      registeredAgent: "Northwest Registered Agent",
      registeredAgentAddress: "2108 N St, Sacramento, CA 95816",
      obligations: [
        { title: "Statement of Information", dueDate: "2027-03-31", status: "open" },
        { title: "CA annual franchise tax", dueDate: "2027-04-15", status: "open" },
      ],
    },
  },
});

export const RESTAURATEUR_DEMO = core({
  id: "restaurateur",
  tier: "hero",
  identity: {
    displayName: "Marcus Doyle",
    email: "marcus.restaurateur@demo.pearl.test",
    primaryResidence: "Austin, TX",
    timezone: "America/Chicago",
    role: "Restaurateur",
    tagline: "Runs a 12-table natural wine bar with a staff of nine",
  },
  goals: [
    { id: "marcus-labor", title: "Keep labor under 32% in December", targetDate: "2026-12-31", notes: "Current projection is 33.4%." },
    { id: "marcus-brunch", title: "Open Sunday brunch", targetDate: "2027-02-01", notes: "Menu, staffing, and permits must be ready." },
  ],
  issues: [
    { id: "marcus-line-cook", title: "Hire replacement line cook", description: "Line cook quit; shortlist has two candidates.", dueDate: "2026-12-30", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Staffing" },
    { id: "marcus-license", title: "Renew liquor license", description: "Accountant needs final signature packet.", dueDate: "2027-01-15", reviewDate: "2026-12-28", state: "active", overdue: false, area: "Compliance" },
    { id: "marcus-fridge", title: "Diagnose walk-in fridge temperature swings", description: "Temperature crossed 41°F twice overnight.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Operations" },
    { id: "marcus-menu-cost", title: "Re-cost winter wine menu", description: "Supplier prices changed; review after holidays.", dueDate: null, reviewDate: "2027-01-04", state: "dormant", overdue: false, area: "Menu" },
  ],
  calendar: [
    { id: "marcus-candidate", summary: "Line cook trial shift", start: "2026-12-26T16:00:00-06:00", end: "2026-12-26T18:00:00-06:00", location: "Doyle Wine Bar", description: "Overlaps Saturday pre-service manager briefing." },
    { id: "marcus-pre-service", summary: "Saturday manager briefing", start: "2026-12-26T17:00:00-06:00", end: "2026-12-26T17:30:00-06:00", location: "Office", description: "Review staffing and walk-in temperature log." },
  ],
  capture: { input: "cook quit + fridge warm again", result: { kind: "issue", title: "Hire line cook and get walk-in inspected", dueDate: "2026-12-30", watchFor: "Candidate replies and another temperature excursion." } },
  continuity: { promise: "Pearl will watch candidate replies and the walk-in log.", followUpAt: "2026-12-26T10:00:00-06:00", status: "watching" },
  bearings: { prompt: "What's at risk this week?", issueIds: ["marcus-line-cook", "marcus-license", "marcus-fridge"], answer: "Staffing is the immediate risk: the line-cook role is open and Saturday's trial overlaps briefing. The walk-in has already exceeded 41°F twice, and the liquor-license packet needs attention before its Jan 15 deadline." },
  memories: ["Won't schedule staff on-call texts before 10am.", "Plans to raise wine prices in January instead of cutting the cocktail budget."],
  correction: "Actually, use marcus@doylewinebar.com for vendor mail.",
  automations: [
    { id: "marcus-labor-summary", name: "Labor percentage after Friday close", instructions: "Report weekly labor cost against the 32% target.", scheduleSummary: "Fridays at 11:30 PM", cron: "30 23 * * 5", lastRun: "acted", lastRunAt: "2026-12-18T23:30:00-06:00", result: "Labor was 33.4%, 1.4 points over target." },
    { id: "marcus-walkin-watch", name: "Walk-in temperature watch", instructions: "Stay quiet unless the walk-in exceeds 41°F.", scheduleSummary: "Daily at 7:00 AM", cron: "0 7 * * *", lastRun: "quiet", lastRunAt: "2026-12-24T07:00:00-06:00", result: "No new excursion; stayed quiet." },
  ],
  responsibilities: [
    { area: "Operations", routine: "Walk-in temperature log", cadence: "daily", lastDoneAt: "2026-12-23T23:15:00-06:00" },
    { area: "Staff", routine: "Staff 1:1s", cadence: "weekly", lastDoneAt: "2026-12-17T15:00:00-06:00" },
    { area: "Compliance", routine: "Health permit inspection prep", cadence: "quarterly", lastDoneAt: null },
  ],
  wikiPages: [{ id: "marcus-directory", title: "Staff & Vendor Directory", markdown: "# Staff & Vendor Directory\n\nWalk-in service: Hill Country Refrigeration, account DWB-204. Last service: 2026-10-14.\n\nLiquor-license accountant: Petra Young, Young & Co." }],
  mailThreads: [],
  driveFiles: [],
  integrations: [{ id: "brex", accountLabel: "Doyle Hospitality Group LLC", records: [{ decemberBudgetCents: 6800000, decemberActualCents: 7045000, cardExpenses: 38 }] }],
  finance: {
    cashBalanceCents: 8420000,
    outstandingCents: 0,
    monthlyBillsRemainingCents: 486000,
    cashBufferMonths: 1.8,
    bills: [
      { name: "Liquor license", amountCents: 320000, cadence: "yearly", nextDueDate: "2027-01-15" },
      { name: "POS fees", amountCents: 98000, cadence: "monthly", nextDueDate: "2026-12-29" },
      { name: "Waste collection", amountCents: 68000, cadence: "monthly", nextDueDate: "2026-12-30" },
    ],
    business: {
      legalName: "Doyle Hospitality Group LLC",
      entityType: "LLC",
      state: "TX",
      registeredAgent: "Capitol Corporate Services",
      registeredAgentAddress: "206 E 9th St, Austin, TX 78701",
      obligations: [{ title: "Texas franchise tax report", dueDate: "2027-05-15", status: "open" }],
    },
    payees: [
      { name: "Lena Ortiz — menu photography", amountPaidCents: 120000, w9Status: "missing" },
      { name: "Tom Bell — HVAC consulting", amountPaidCents: 85000, w9Status: "missing" },
      { name: "Sunday Jazz Trio", amountPaidCents: 240000, w9Status: "verified" },
    ],
  },
});

export const BRAND_OWNER_DEMO = core({
  id: "brand-owner",
  tier: "hero",
  identity: { displayName: "Priya Nair", email: "priya.brand@demo.pearl.test", primaryResidence: "New York, NY", timezone: "America/New_York", role: "DTC skincare brand owner", tagline: "Solo founder, three SKUs, Shopify and a 3PL" },
  goals: [
    { id: "priya-50k", title: "Reach a repeatable $50k month", targetDate: "2027-03-31", notes: "Repeat purchase and paid acquisition both need to hold." },
    { id: "priya-serum-restock", title: "Restock Serum 01 without a stockout", targetDate: "2027-01-08", notes: "Reorder point is 420 units; 11 days of cover remain." },
  ],
  issues: [
    { id: "priya-shipment", title: "Manufacturer shipment delayed — ETA unclear", description: "Serum 01 production lot has not left the manufacturer.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Inventory" },
    { id: "priya-support", title: "Clear 47 support tickets after TikTok spike", description: "Most questions concern shipping estimates and irritation.", dueDate: "2026-12-26", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Customer support" },
    { id: "priya-returns-copy", title: "Publish holiday return policy copy", description: "Draft needs legal pass and Shopify update.", dueDate: "2026-12-25", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Storefront" },
    { id: "priya-wholesale", title: "Review wholesale channel experiment", description: "Revisit after restock is stable.", dueDate: null, reviewDate: "2027-01-18", state: "dormant", overdue: false, area: "Growth" },
  ],
  calendar: [
    { id: "priya-manufacturer-call", summary: "Serum 01 manufacturer escalation", start: "2026-12-24T11:00:00-05:00", end: "2026-12-24T11:45:00-05:00", location: "Google Meet", description: "Overlaps support backlog triage." },
    { id: "priya-support-triage", summary: "Support backlog triage", start: "2026-12-24T10:30:00-05:00", end: "2026-12-24T12:00:00-05:00", location: "Home office", description: "Work through high-risk tickets first." },
  ],
  capture: { input: "shipment still not moving + 47 tickets", result: { kind: "issue", title: "Escalate Serum 01 shipment and protect stockout date", dueDate: "2026-12-24", watchFor: "Manufacturer ETA and inventory falling below seven days." } },
  continuity: { promise: "Pearl will watch for the manufacturer's ETA and alert before seven days of cover.", followUpAt: "2026-12-25T09:00:00-05:00", status: "watching" },
  bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["priya-shipment", "priya-support", "priya-returns-copy"], answer: "The Serum 01 delay is the biggest risk because it threatens the restock goal. You also have 47 support tickets after the TikTok spike and the holiday return policy must publish by Friday." },
  memories: ["Prefers inventory warnings at 14 and 7 days of cover.", "Does not discount Serum 01.", "Uses the new 3PL contact, Elena Ruiz."],
  correction: "Actually, the new 3PL email is ops@northstar3pl.example.",
  automations: [
    { id: "priya-support-digest", name: "Support ticket backlog digest", instructions: "Flag only when open tickets exceed 25.", scheduleSummary: "Daily at 8:30 AM", cron: "30 8 * * *", lastRun: "acted", lastRunAt: "2026-12-24T08:30:00-05:00", result: "47 open tickets, 12 marked shipping-risk." },
    { id: "priya-stock-watch", name: "Serum 01 stock cover", instructions: "Stay quiet unless cover falls below 14 days or an ETA changes.", scheduleSummary: "Daily at 7:30 AM", cron: "30 7 * * *", lastRun: "quiet", lastRunAt: "2026-12-23T07:30:00-05:00", result: "Cover unchanged; stayed quiet." },
  ],
  responsibilities: [
    { area: "Inventory", routine: "Review SKU cover and reorder points", cadence: "weekly", lastDoneAt: "2026-12-21T09:00:00-05:00" },
    { area: "Customer support", routine: "Review support macros", cadence: "monthly", lastDoneAt: null },
  ],
  wikiPages: [{ id: "priya-fulfillment", title: "Fulfillment Playbook", markdown: "# Fulfillment Playbook\n\nNorthstar 3PL account opened 2026-08-12. Reorder Serum 01 at 420 units or 21 days of cover, whichever comes first.\n\nReturns: unopened within 30 days; irritation cases get a prepaid label." }],
  mailThreads: [{ id: "priya-manufacturer-mail", subject: "Re: Serum 01 lot 26-1204", from: "production@asterlabs.example", date: "2026-12-23T17:18:00-05:00", snippet: "QA release is complete; freight pickup is not yet confirmed.", unread: true, body: "QA released the lot. We are still waiting for the carrier to confirm pickup." }],
  driveFiles: [],
  integrations: [
    { id: "gmail", accountLabel: "priya@nairskincare.example", records: [{ unreadThreads: 8, manufacturerReply: true }] },
    { id: "brex", accountLabel: "Nair Skincare Inc.", records: [{ decemberBudgetCents: 4200000, decemberActualCents: 3910000 }] },
    { id: "posthog", accountLabel: "Nair Skincare", records: [{ campaign: "TikTok spike", visitors: 18400, conversionRate: 0.031, bounceRate: 0.62 }] },
    { id: "sentry", accountLabel: "nair-shopify", records: [{ unresolvedErrors: 2, highestImpact: "Checkout extension timeout" }] },
    { id: "github", accountLabel: "nair-skincare/storefront", records: [{ openPullRequests: 1, openIssues: 3 }] },
  ],
  finance: {
    cashBalanceCents: 12840000,
    outstandingCents: 0,
    monthlyBillsRemainingCents: 327000,
    cashBufferMonths: 3.4,
    bills: [
      { name: "Northstar 3PL storage and pick fees", amountCents: 221000, cadence: "monthly", nextDueDate: "2026-12-30" },
      { name: "Shopify", amountCents: 39900, cadence: "monthly", nextDueDate: "2026-12-28" },
      { name: "Aster Labs COGS invoice", amountCents: 66100, cadence: "variable", nextDueDate: "2026-12-31" },
    ],
    business: {
      legalName: "Nair Skincare Inc.",
      entityType: "C-Corp",
      state: "DE",
      registeredAgent: "Harbor Compliance",
      registeredAgentAddress: "16192 Coastal Hwy, Lewes, DE 19958",
      obligations: [
        { title: "Delaware annual report and franchise tax", dueDate: "2027-03-01", status: "open" },
        { title: "NY sales tax return", dueDate: "2027-03-20", status: "open" },
        { title: "CA sales tax return", dueDate: "2027-01-31", status: "open" },
        { title: "TX sales tax return", dueDate: "2027-01-20", status: "open" },
      ],
    },
  },
});

export const MUSICIAN_DEMO = core({
  id: "musician",
  tier: "hero",
  identity: { displayName: "Jonah Lee", email: "jonah.musician@demo.pearl.test", primaryResidence: "Brooklyn, NY", timezone: "America/New_York", role: "Touring guitarist and session player", tagline: "Tracks an EP between tours and session calls" },
  goals: [
    { id: "jonah-ep", title: "Release EP (3/5 songs tracked)", targetDate: "2027-04-15", notes: "Track two songs, mix, master, and distribute." },
    { id: "jonah-college-shows", title: "Book 10 spring college shows", targetDate: "2027-02-28", notes: "Four holds, two confirmed." },
  ],
  issues: [
    { id: "jonah-drummer", title: "Get drummer confirmation for January tour", description: "Tour routing cannot lock until Cam confirms.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Tour" },
    { id: "jonah-sync", title: "Sign sync placement paperwork", description: "Publisher needs signature before holiday close.", dueDate: "2026-12-25", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Rights" },
    { id: "jonah-memos", title: "Organize bridge voice-memo ideas", description: "Voice memos are scattered across the phone.", dueDate: null, reviewDate: "2027-01-06", state: "dormant", overdue: false, area: "Songwriting" },
    { id: "jonah-routing", title: "Confirm Albany and Amherst routing", description: "Holds expire next week.", dueDate: "2026-12-29", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Tour" },
  ],
  calendar: [
    { id: "jonah-session", summary: "Arrowhead Press session guitar", start: "2026-12-26T15:00:00-05:00", end: "2026-12-26T18:00:00-05:00", location: "Greenpoint Sound", description: "Overlaps tour routing call." },
    { id: "jonah-routing-call", summary: "January tour routing call", start: "2026-12-26T17:00:00-05:00", end: "2026-12-26T17:45:00-05:00", location: "Phone", description: "Needs rescheduling around session." },
  ],
  capture: { input: "drummer still hasn't confirmed + bridge memo Tuesday", result: { kind: "issue", title: "Get Cam's tour confirmation and locate Tuesday bridge memo", dueDate: "2026-12-25", watchFor: "A reply from Cam." } },
  continuity: { promise: "Pearl will watch for Cam's reply and follow up Friday if unresolved.", followUpAt: "2026-12-25T11:00:00-05:00", status: "watching" },
  bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["jonah-drummer", "jonah-sync", "jonah-memos"], answer: "Cam's January-tour confirmation is overdue, the sync-placement paperwork needs signing by Friday, and your bridge ideas are still scattered across voice memos." },
  memories: ["Ideas arrive as voice memos; search them first when Jonah says “that idea.”", "No shows on Yom Kippur.", "Prefers afternoon sessions."],
  correction: "Actually, Cam's new email is cam.drums@arrowhead.example.",
  automations: [
    { id: "jonah-drummer-watch", name: "Watch for Cam's tour reply", instructions: "Notify when Cam confirms or declines January dates; otherwise no_reply.", scheduleSummary: "Daily at noon", cron: "0 12 * * *", lastRun: "quiet", lastRunAt: "2026-12-24T12:00:00-05:00", result: "No reply; stayed quiet." },
    { id: "jonah-routing-digest", name: "College-show hold digest", instructions: "List holds expiring in the next seven days.", scheduleSummary: "Mondays at 10:00 AM", cron: "0 10 * * 1", lastRun: "acted", lastRunAt: "2026-12-21T10:00:00-05:00", result: "Albany and Amherst holds expire Dec 29." },
  ],
  responsibilities: [
    { area: "Practice", routine: "Practice and songwriting", cadence: "daily", lastDoneAt: "2026-12-22T23:00:00-05:00" },
    { area: "Archives", routine: "Back up stems", cadence: "weekly", lastDoneAt: null },
  ],
  wikiPages: [{ id: "jonah-tour-setup", title: "Tour Setup", markdown: "# Tour Setup\n\nPedalboard power supply replaced 2026-10-09.\n\nRig: Jazzmaster → tuner → compressor → drive → delay → amp sim. Carry one DI and two 15-foot XLRs." }],
  mailThreads: [{ id: "jonah-sync-mail", subject: "Signature needed: Northline sync placement", from: "clearance@northline.example", date: "2026-12-23T13:04:00-05:00", snippet: "Please sign before our office closes Friday.", unread: true, body: "The placement is approved pending your signature on the attached split sheet." }],
  driveFiles: [],
  integrations: [{ id: "gmail", accountLabel: "jonah@jonahlee.music", records: [{ unreadThreads: 3, signatureRequests: 1 }] }],
  finance: {
    cashBalanceCents: 724000,
    outstandingCents: 0,
    monthlyBillsRemainingCents: 94000,
    cashBufferMonths: 1.6,
    bills: [{ name: "Rehearsal room", amountCents: 94000, cadence: "monthly", nextDueDate: "2026-12-30" }],
    payees: [
      { name: "Cam Rivera — session drums", amountPaidCents: 180000, w9Status: "received" },
      { name: "Nia Brooks — mastering", amountPaidCents: 90000, w9Status: "verified" },
    ],
  },
});

export const THERAPIST_DEMO = core({
  id: "therapist",
  tier: "hero",
  identity: { displayName: "Dr. Rebecca Stone", email: "rebecca.therapist@demo.pearl.test", primaryResidence: "Boulder, CO", timezone: "America/Denver", role: "Private-practice therapist", tagline: "Handles the admin around 22 client sessions a week" },
  goals: [
    { id: "rebecca-notes", title: "Finish notes within 24 hours", targetDate: "2027-03-31", notes: "Administrative tracking only; no clinical content in Pearl." },
    { id: "rebecca-thursday-slot", title: "Fill Thursday 2pm slot", targetDate: "2027-01-31", notes: "Use initials only in calendar events." },
  ],
  issues: [
    { id: "rebecca-claim", title: "Appeal denied insurance claim", description: "Administrative appeal; clinical details remain in the practice system.", dueDate: "2027-01-08", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Billing" },
    { id: "rebecca-intakes", title: "Follow up on two outstanding intake forms", description: "Use initials R.L. and A.K. only.", dueDate: "2026-12-26", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Intake" },
    { id: "rebecca-ce", title: "Register for ethics CE workshop", description: "Registration closes Friday.", dueDate: "2026-12-25", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Professional development" },
    { id: "rebecca-referrals", title: "Refresh referral directory", description: "Review after the holiday break.", dueDate: null, reviewDate: "2027-01-11", state: "dormant", overdue: false, area: "Practice admin" },
  ],
  calendar: [
    { id: "rebecca-ce-call", summary: "CE workshop orientation", start: "2026-12-24T14:00:00-07:00", end: "2026-12-24T14:30:00-07:00", location: "Zoom", description: "Overlaps the open Thursday slot held for a prospective client." },
    { id: "rebecca-client-hold", summary: "Hold — prospective client", start: "2026-12-24T14:00:00-07:00", end: "2026-12-24T14:50:00-07:00", location: "Office", description: "No client name in title." },
  ],
  capture: { input: "claim denied + two forms still missing", result: { kind: "issue", title: "Appeal denied claim and follow up on R.L./A.K. forms", dueDate: "2027-01-08", watchFor: "Portal status changes and returned forms, without storing clinical content." } },
  continuity: { promise: "Pearl will watch the billing portal and form status, not clinical records.", followUpAt: "2026-12-28T17:00:00-07:00", status: "watching" },
  bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["rebecca-claim", "rebecca-intakes", "rebecca-ce"], answer: "Three administrative items: register for the ethics CE workshop by Friday, follow up on the two outstanding intake forms using initials only, and prepare the denied-claim appeal due Jan 8. I won't pull or summarize clinical notes." },
  memories: ["Never put client names in calendar titles; use initials only.", "Block one February week for snowboarding.", "Pearl handles practice admin, never clinical decision-making."],
  correction: "Actually, use billing@stonepractice.example for insurance follow-ups.",
  automations: [
    { id: "rebecca-notes-check", name: "Notes-not-done check", instructions: "On weekdays, stay quiet unless administrative note status is pending more than 24 hours. Never include clinical text.", scheduleSummary: "Weekdays at 6:00 PM", cron: "0 18 * * 1-5", lastRun: "quiet", lastRunAt: "2026-12-23T18:00:00-07:00", result: "No notes over 24 hours; stayed quiet." },
    { id: "rebecca-ce-deadline", name: "CE deadline check", instructions: "Notify when a CE registration deadline is within seven days.", scheduleSummary: "Mondays at 8:00 AM", cron: "0 8 * * 1", lastRun: "acted", lastRunAt: "2026-12-21T08:00:00-07:00", result: "Ethics workshop registration closes Friday." },
  ],
  responsibilities: [
    { area: "Professional development", routine: "Review CE credit progress", cadence: "monthly", lastDoneAt: "2026-12-01T09:00:00-07:00" },
    { area: "Compliance", routine: "License renewal review", cadence: "yearly", lastDoneAt: null },
  ],
  wikiPages: [{ id: "rebecca-policies", title: "Practice Policies", markdown: "# Practice Policies\n\nBilling portal steps verified 2026-11-18.\n\nPearl stores administrative status only. Clinical notes remain in the practice management system. Calendar titles use initials." }],
  mailThreads: [],
  driveFiles: [],
  integrations: [{ id: "google-calendar", accountLabel: "calendar@stonepractice.example", records: [{ initialsOnly: true, conflictsThisWeek: 1 }] }],
  finance: {
    cashBalanceCents: 2180000,
    outstandingCents: 0,
    monthlyBillsRemainingCents: 42600,
    cashBufferMonths: 2.8,
    bills: [
      { name: "Practice management software", amountCents: 9900, cadence: "monthly", nextDueDate: "2026-12-28" },
      { name: "Liability insurance", amountCents: 12700, cadence: "monthly", nextDueDate: "2026-12-30" },
      { name: "Malpractice policy", amountCents: 20000, cadence: "monthly reserve", nextDueDate: "2026-12-31" },
    ],
    business: {
      legalName: "Rebecca Stone Therapy PLLC",
      entityType: "PLLC (pending)",
      state: "CO",
      registeredAgent: "Appointment pending",
      registeredAgentAddress: "Not yet recorded",
      obligations: [
        { title: "Complete registered-agent appointment", dueDate: "2027-01-15", status: "in-progress" },
        { title: "File PLLC formation", dueDate: "2027-01-31", status: "in-progress" },
      ],
    },
  },
});

const coreOnlyFixtures: readonly DemoAccountFixture[] = [
  core({
    id: "creative-director",
    identity: { displayName: "Sofia Reyes", email: "sofia.creative@demo.pearl.test", primaryResidence: "Los Angeles, CA", timezone: "America/Los_Angeles", role: "Creative Director", tagline: "Freelances for two agencies plus her own clients" },
    goals: [
      { id: "sofia-nike", title: "Close Nike pitch", targetDate: "2027-01-10", notes: "Strategy, treatment, and final deck." },
      { id: "sofia-hours", title: "Keep billable work at or below 25 hours/week", targetDate: "2027-03-31", notes: "Protect creative-development time." },
    ],
    issues: [
      { id: "sofia-feedback", title: "Unblock client feedback loop", description: "Client has been silent for six days.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Clients" },
      { id: "sofia-illustrator", title: "Pay illustrator contractor invoice", description: "Invoice is approved but not paid.", dueDate: "2026-12-25", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Business admin" },
      { id: "sofia-pitches", title: "Sequence three pitches due next week", description: "Nike, Laurel, and Arrowhead Press overlap.", dueDate: "2026-12-29", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Pitches" },
      { id: "sofia-portfolio", title: "Refresh portfolio case-study order", description: "Revisit after the Nike pitch.", dueDate: null, reviewDate: "2027-01-18", state: "dormant", overdue: false, area: "Portfolio" },
    ],
    calendar: [
      { id: "sofia-nike-review", summary: "Nike pitch internal review", start: "2026-12-28T10:00:00-08:00", end: "2026-12-28T11:00:00-08:00", location: "Notion/Zoom", description: "Overlaps Laurel pitch kickoff." },
      { id: "sofia-laurel-kickoff", summary: "Laurel pitch kickoff", start: "2026-12-28T10:30:00-08:00", end: "2026-12-28T11:30:00-08:00", location: "Google Meet", description: "Cross-project conflict." },
    ],
    capture: { input: "client ghosted + 3 pitches same week", result: { kind: "issue", title: "Escalate feedback and sequence Nike, Laurel, Arrowhead pitches", dueDate: "2026-12-26", watchFor: "Client feedback reply." } },
    continuity: { promise: "Pearl will watch for client feedback and follow up Friday.", followUpAt: "2026-12-25T10:00:00-08:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["sofia-feedback", "sofia-illustrator", "sofia-pitches"], answer: "The six-day feedback silence is blocking delivery, the illustrator invoice is due Friday, and three pitches collide next week—including an overlapping Nike review and Laurel kickoff." },
  }),
  core({
    id: "sound-engineer",
    identity: { displayName: "Eli Ward", email: "eli.sound@demo.pearl.test", primaryResidence: "Nashville, TN", timezone: "America/Chicago", role: "Sound Engineer", tagline: "Mixing and live sound, with a home-studio build in progress" },
    goals: [
      { id: "eli-mixes", title: "Complete four mixes/month at $1,200 each", targetDate: "2027-03-31", notes: "Two delivered this month." },
      { id: "eli-soundproof", title: "Soundproof home studio corner", targetDate: "2027-02-15", notes: "Panels, bass traps, and door seal." },
    ],
    issues: [
      { id: "eli-revisions", title: "Clear client revision backlog", description: "Three projects have exceeded turnaround.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Mixes" },
      { id: "eli-protools", title: "Renew Pro Tools license", description: "Annual renewal.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Software" },
      { id: "eli-apollo", title: "Check Apollo Twin repair status", description: "Interface remains in shop.", dueDate: "2026-12-26", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Gear" },
      { id: "eli-cables", title: "Re-label live cable trunks", description: "Do after New Year's shows.", dueDate: null, reviewDate: "2027-01-11", state: "dormant", overdue: false, area: "Live sound" },
    ],
    calendar: [
      { id: "eli-revision-call", summary: "Revision call — Arrowhead Press", start: "2026-12-28T13:00:00-06:00", end: "2026-12-28T14:00:00-06:00", location: "Zoom", description: "Overlaps Pro Tools renewal support slot." },
      { id: "eli-avid-support", summary: "Avid renewal support", start: "2026-12-28T13:30:00-06:00", end: "2026-12-28T14:00:00-06:00", location: "Phone", description: "License deadline conflict." },
    ],
    capture: { input: "revisions piling up + Apollo still in shop", result: { kind: "issue", title: "Sequence revision backlog and chase Apollo repair", dueDate: "2026-12-26", watchFor: "Repair-shop status update." } },
    continuity: { promise: "Pearl will watch for the repair update and check again Friday.", followUpAt: "2026-12-25T11:00:00-06:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["eli-revisions", "eli-protools", "eli-apollo"], answer: "The overdue revision backlog is slipping turnaround, Pro Tools renews Dec 28, and the Apollo Twin is still in the shop with no confirmed return date." },
  }),
  core({
    id: "architect",
    identity: { displayName: "David Park", email: "david.architect@demo.pearl.test", primaryResidence: "Seattle, WA", timezone: "America/Los_Angeles", role: "Architect", tagline: "Runs a three-person boutique studio" },
    goals: [
      { id: "david-adu", title: "Submit Fremont ADU permit set", targetDate: "2027-01-20", notes: "Dependent on structural redlines and signed scope change." },
      { id: "david-ti", title: "Win one commercial tenant improvement", targetDate: "2027-03-31", notes: "Two qualified leads." },
    ],
    issues: [
      { id: "david-redlines", title: "Get structural engineer redlines", description: "Waiting five days.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Fremont ADU" },
      { id: "david-change-order", title: "Sign scope-creep change order", description: "Client requested added stair details.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Fremont ADU" },
      { id: "david-ce", title: "Plan remaining CE credits", description: "Credits due in March.", dueDate: "2027-03-15", reviewDate: "2026-12-29", state: "active", overdue: false, area: "License" },
      { id: "david-samples", title: "Archive material samples", description: "Low urgency studio cleanup.", dueDate: null, reviewDate: "2027-01-25", state: "dormant", overdue: false, area: "Studio" },
    ],
    calendar: [
      { id: "david-engineer", summary: "Structural engineer redline review", start: "2026-12-28T11:00:00-08:00", end: "2026-12-28T12:00:00-08:00", location: "Teams", description: "Overlaps ADU client change-order review." },
      { id: "david-client", summary: "Fremont ADU client review", start: "2026-12-28T11:30:00-08:00", end: "2026-12-28T12:30:00-08:00", location: "Studio", description: "Dependent meetings conflict." },
    ],
    capture: { input: "still no redlines + client wants more stair details", result: { kind: "issue", title: "Escalate structural redlines and issue stair-detail change order", dueDate: "2026-12-28", watchFor: "Engineer redlines and signed change order." } },
    continuity: { promise: "Pearl will watch for the engineer's redlines and the signed change order.", followUpAt: "2026-12-28T09:00:00-08:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["david-redlines", "david-change-order", "david-ce"], answer: "The Fremont permit set is blocked by structural redlines now five days late; the added stair details need a signed change order; and you should map the CE credits due in March." },
  }),
  core({
    id: "soybean-farmer",
    identity: { displayName: "Hank Miller", email: "hank.farmer@demo.pearl.test", primaryResidence: "Ames, IA", timezone: "America/Chicago", role: "Soybean Farmer", tagline: "Fourth generation, 1,200 acres, co-op plus direct sales" },
    goals: [
      { id: "hank-contract", title: "Contract 80% of the 2027 crop", targetDate: "2027-02-28", notes: "Keep roughly 60% through the co-op." },
      { id: "hank-soil", title: "Soil test every field", targetDate: "2026-12-31", notes: "Nine of twelve fields complete." },
    ],
    issues: [
      { id: "hank-combine", title: "Approve $8k combine repair", description: "Repair needed before storage.", dueDate: "2026-12-21", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Equipment" },
      { id: "hank-grain", title: "Decide whether to hold or sell grain-bin inventory", description: "Local basis dropped 12 cents.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Marketing" },
      { id: "hank-usda", title: "Submit USDA paperwork", description: "Forms due Jan 5.", dueDate: "2027-01-05", reviewDate: "2026-12-29", state: "active", overdue: false, area: "Compliance" },
      { id: "hank-fence", title: "Map north-field fence repair", description: "Wait until spring planning.", dueDate: null, reviewDate: "2027-02-01", state: "dormant", overdue: false, area: "Fields" },
    ],
    calendar: [
      { id: "hank-repair", summary: "Combine repair estimate review", start: "2026-12-28T09:00:00-06:00", end: "2026-12-28T10:00:00-06:00", location: "Miller Grain shop", description: "Overlaps co-op pricing call." },
      { id: "hank-coop", summary: "Co-op crop pricing call", start: "2026-12-28T09:30:00-06:00", end: "2026-12-28T10:00:00-06:00", location: "Phone", description: "Repair and pricing decisions collide." },
    ],
    capture: { input: "combine is 8k + price dropped again", result: { kind: "issue", title: "Approve combine repair and review hold-vs-sell thresholds", dueDate: "2026-12-28", watchFor: "Co-op basis improvement." } },
    continuity: { promise: "Pearl will watch the co-op basis and keep the USDA countdown visible.", followUpAt: "2026-12-28T07:00:00-06:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["hank-combine", "hank-grain", "hank-usda"], answer: "The overdue $8k combine repair needs a decision, the grain hold-vs-sell call is due Monday after the basis drop, and USDA paperwork is due Jan 5." },
    memories: ["Sells about 60% through the co-op regardless of spot price.", "Bad knees; book a trailer before harvest."],
    correction: "Actually, use hank@millergrain.example for co-op notices.",
    automations: [{ id: "hank-usda-countdown", name: "USDA deadline countdown", instructions: "Give a weekly countdown until the Jan 5 filing is complete.", scheduleSummary: "Mondays at 7:00 AM", cron: "0 7 * * 1", lastRun: "acted", lastRunAt: "2026-12-21T07:00:00-06:00", result: "15 days remain; two forms still need signatures." }],
    responsibilities: [
      { area: "Storage", routine: "Grain bin checks", cadence: "weekly", lastDoneAt: "2026-12-12T08:00:00-06:00" },
      { area: "Equipment", routine: "Equipment maintenance log", cadence: "monthly", lastDoneAt: null },
    ],
    wikiPages: [{ id: "hank-farm-layout", title: "Farm Layout & Equipment", markdown: "# Farm Layout & Equipment\n\nCombine serviced 2026-09-18 at Heartland Equipment.\n\nBins 1–3 are north of County Road E18; Field 7 is the wettest parcel." }],
    finance: {
      cashBalanceCents: 28400000,
      outstandingCents: 0,
      monthlyBillsRemainingCents: 412000,
      cashBufferMonths: 4.2,
      bills: [
        { name: "Equipment loan", amountCents: 312000, cadence: "monthly", nextDueDate: "2026-12-30" },
        { name: "Co-op dues", amountCents: 60000, cadence: "yearly", nextDueDate: "2027-01-05" },
        { name: "USDA certification renewal", amountCents: 40000, cadence: "yearly", nextDueDate: "2027-01-05" },
      ],
      business: {
        legalName: "Miller Grain LLC",
        entityType: "LLC",
        state: "IA",
        registeredAgent: "Hank Miller",
        registeredAgentAddress: "1840 County Road E18, Ames, IA 50010",
        obligations: [{ title: "Iowa biennial report", dueDate: "2027-06-30", status: "open" }],
      },
    },
  }),
  core({
    id: "coffee-roaster",
    identity: { displayName: "Ana Ortiz", email: "ana.roaster@demo.pearl.test", primaryResidence: "Portland, OR", timezone: "America/Los_Angeles", role: "Coffee Roaster", tagline: "Runs a roastery and one café" },
    goals: [
      { id: "ana-subs", title: "Launch subscription and reach 200 subscribers", targetDate: "2027-03-31", notes: "Pilot has 38 subscribers." },
      { id: "ana-guatemala", title: "Source a new Guatemala lot", targetDate: "2027-02-15", notes: "Three samples requested." },
    ],
    issues: [
      { id: "ana-maintenance", title: "Complete overdue roaster maintenance", description: "Burner inspection is late.", dueDate: "2026-12-20", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Roastery" },
      { id: "ana-coverage", title: "Find Saturday barista coverage", description: "Callout left opening shift uncovered.", dueDate: "2026-12-26", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Staffing" },
      { id: "ana-wholesale", title: "Follow up with 30-day-late wholesale account", description: "Arrowhead Press café owes $1,860.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Wholesale" },
      { id: "ana-labels", title: "Refresh retail bag labels", description: "Wait for new lot selection.", dueDate: null, reviewDate: "2027-02-01", state: "dormant", overdue: false, area: "Packaging" },
    ],
    calendar: [
      { id: "ana-tech", summary: "Roaster technician visit", start: "2026-12-26T08:00:00-08:00", end: "2026-12-26T10:00:00-08:00", location: "Roastery", description: "Overlaps Saturday opening coverage gap." },
      { id: "ana-opening", summary: "Cover café opening shift", start: "2026-12-26T07:00:00-08:00", end: "2026-12-26T11:00:00-08:00", location: "Café", description: "Cannot be in both locations." },
    ],
    capture: { input: "barista out Saturday + roaster service overdue", result: { kind: "issue", title: "Cover Saturday opening and coordinate roaster technician", dueDate: "2026-12-26", watchFor: "Staff coverage reply." } },
    continuity: { promise: "Pearl will watch the staff thread and confirm coverage Friday.", followUpAt: "2026-12-25T10:00:00-08:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["ana-maintenance", "ana-coverage", "ana-wholesale"], answer: "Roaster maintenance is overdue, Saturday opening still lacks barista coverage and conflicts with the technician visit, and the wholesale account is now 30 days late." },
  }),
  core({
    id: "personal-trainer",
    identity: { displayName: "Jake Torres", email: "jake.trainer@demo.pearl.test", primaryResidence: "Miami, FL", timezone: "America/New_York", role: "Personal Trainer", tagline: "Hybrid online and in-person coach with 35 clients" },
    goals: [
      { id: "jake-retain", title: "Retain 90% of January cohort", targetDate: "2027-01-31", notes: "Flag payment and attendance risks." },
      { id: "jake-challenge", title: "Launch six-week challenge", targetDate: "2027-02-01", notes: "Program, checkout, and onboarding." },
    ],
    issues: [
      { id: "jake-dues", title: "Follow up with five clients on December dues", description: "Five balances remain unpaid.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Clients" },
      { id: "jake-lease", title: "Renegotiate gym lease", description: "Landlord call this week.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Business" },
      { id: "jake-pdfs", title: "Consolidate challenge program PDFs", description: "Versions are scattered in Drive.", dueDate: "2026-12-26", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Programs" },
      { id: "jake-merch", title: "Revisit branded resistance bands", description: "Not needed for launch.", dueDate: null, reviewDate: "2027-02-15", state: "dormant", overdue: false, area: "Merch" },
    ],
    calendar: [
      { id: "jake-landlord", summary: "Gym lease negotiation", start: "2026-12-28T12:00:00-05:00", end: "2026-12-28T13:00:00-05:00", location: "Gym office", description: "Overlaps client assessment." },
      { id: "jake-assessment", summary: "Client assessment — M.R.", start: "2026-12-28T12:30:00-05:00", end: "2026-12-28T13:30:00-05:00", location: "Training floor", description: "Needs rescheduling." },
    ],
    capture: { input: "5 haven't paid + lease call this week", result: { kind: "issue", title: "Follow up on unpaid dues and prepare gym lease position", dueDate: "2026-12-28", watchFor: "Client payments." } },
    continuity: { promise: "Pearl will watch for the five payments and flag anyone still unresolved Friday.", followUpAt: "2026-12-25T09:00:00-05:00", status: "watching" },
    bearings: { prompt: "Who needs my attention?", issueIds: ["jake-dues", "jake-lease", "jake-pdfs"], answer: "Five clients still owe December dues, the gym lease negotiation is Monday and conflicts with M.R.'s assessment, and the challenge-program PDFs need consolidating before launch work continues." },
    driveFiles: [{ id: "jake-challenge-pdf", name: "Six Week Challenge — Program v7.pdf", modifiedTime: "2026-12-22T14:00:00-05:00", content: "Canonical six-week challenge plan, version 7. Supersedes v5 and v6." }],
    integrations: [{ id: "google-drive", accountLabel: "jake@torrestraining.example", records: [{ files: 4, canonical: "Six Week Challenge — Program v7.pdf" }] }],
    responsibilities: [
      { area: "Clients", routine: "Client program reviews", cadence: "weekly", lastDoneAt: "2026-12-22T18:00:00-05:00" },
      { area: "Compliance", routine: "First-aid certification renewal", cadence: "yearly", lastDoneAt: "2026-03-01T09:00:00-05:00" },
    ],
    finance: {
      cashBalanceCents: 1140000,
      outstandingCents: 87500,
      monthlyBillsRemainingCents: 214000,
      cashBufferMonths: 1.9,
      bills: [{ name: "Gym rent", amountCents: 214000, cadence: "monthly", nextDueDate: "2027-01-01" }],
      payees: [{ name: "Luca James — challenge videographer", amountPaidCents: 95000, w9Status: "received" }],
    },
  }),
  core({
    id: "artisan-craftsperson",
    identity: { displayName: "Willow Finch", email: "willow.ceramics@demo.pearl.test", primaryResidence: "Asheville, NC", timezone: "America/New_York", role: "Ceramicist", tagline: "Sells through Etsy and regional markets" },
    goals: [
      { id: "willow-mugs", title: "Recover holiday-market mug production", targetDate: "2026-12-28", notes: "Original Dec 14 target missed after kiln damage." },
      { id: "willow-wholesale", title: "Open wholesale with five shops", targetDate: "2027-03-31", notes: "Two warm leads." },
    ],
    issues: [
      { id: "willow-cracks", title: "Recover from kiln firing that cracked 12 pieces", description: "Rework production plan and clay body.", dueDate: "2026-12-18", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Production" },
      { id: "willow-shipping", title: "Reprice for higher shipping costs", description: "Average zone cost rose 14%.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Pricing" },
      { id: "willow-permit", title: "Confirm market tent permit", description: "Organizer has not acknowledged upload.", dueDate: "2026-12-26", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Markets" },
      { id: "willow-glazes", title: "Catalog glaze test tiles", description: "Do after production recovery.", dueDate: null, reviewDate: "2027-01-18", state: "dormant", overdue: false, area: "Studio" },
    ],
    calendar: [
      { id: "willow-refire", summary: "Recovery kiln firing", start: "2026-12-26T08:00:00-05:00", end: "2026-12-26T13:00:00-05:00", location: "Studio", description: "Overlaps market permit inspection." },
      { id: "willow-inspection", summary: "Market tent permit inspection", start: "2026-12-26T10:00:00-05:00", end: "2026-12-26T11:00:00-05:00", location: "Market grounds", description: "Cannot leave firing unattended." },
    ],
    capture: { input: "12 cracked + shipping jumped again", result: { kind: "issue", title: "Rebuild mug production plan and reprice shipping", dueDate: "2026-12-28", watchFor: "Market permit confirmation." } },
    continuity: { promise: "Pearl will watch for the tent-permit confirmation and check Friday.", followUpAt: "2026-12-25T10:00:00-05:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["willow-cracks", "willow-shipping", "willow-permit"], answer: "The cracked firing has left production behind, shipping prices need updating before the next orders, and the market tent permit is still unconfirmed—with its inspection overlapping the recovery firing." },
  }),
  core({
    id: "model",
    identity: { displayName: "Zara Adeyemi", email: "zara.model@demo.pearl.test", primaryResidence: "New York, NY", timezone: "America/New_York", role: "Model", tagline: "Signed talent balancing castings, shoots, and travel" },
    goals: [
      { id: "zara-nyfw", title: "Book NYFW from three castings this week", targetDate: "2027-02-12", notes: "Casting follow-ups and availability." },
      { id: "zara-post", title: "Post three times/week without burnout", targetDate: "2027-03-31", notes: "Batch rather than daily production." },
    ],
    issues: [
      { id: "zara-contract", title: "Get e-commerce shoot contract from agency", description: "Shoot is held but contract has not arrived.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Bookings" },
      { id: "zara-comp", title: "Update comp card", description: "Agency requested new measurements and selects.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Portfolio" },
      { id: "zara-conflict", title: "Resolve Thursday fitting/shoot travel conflict", description: "Fitting in SoHo overlaps train to Philadelphia.", dueDate: "2026-12-24", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Calendar" },
      { id: "zara-test", title: "Plan spring test shoot", description: "Revisit after NYFW.", dueDate: null, reviewDate: "2027-02-20", state: "dormant", overdue: false, area: "Portfolio" },
    ],
    calendar: [
      { id: "zara-fitting", summary: "Fitting — S.K. campaign", start: "2026-12-24T13:00:00-05:00", end: "2026-12-24T14:30:00-05:00", location: "SoHo", description: "Overlaps departure for Philadelphia shoot." },
      { id: "zara-train", summary: "Train to Philadelphia ecomm shoot", start: "2026-12-24T14:00:00-05:00", end: "2026-12-24T15:30:00-05:00", location: "Penn Station", description: "Travel conflict." },
    ],
    capture: { input: "still no contract + fitting clashes with Philly train", result: { kind: "issue", title: "Chase ecomm contract and resolve fitting/travel conflict", dueDate: "2026-12-24", watchFor: "Agency contract email." } },
    continuity: { promise: "Pearl will watch for the contract and follow up with the agency Friday.", followUpAt: "2026-12-25T10:00:00-05:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["zara-contract", "zara-comp", "zara-conflict"], answer: "The ecomm contract is overdue, your comp card update is due Monday, and Thursday's SoHo fitting overlaps the train you need for the Philadelphia shoot." },
  }),
  core({
    id: "content-creator",
    identity: { displayName: "Tyler Kim", email: "tyler.creator@demo.pearl.test", primaryResidence: "Los Angeles, CA", timezone: "America/Los_Angeles", role: "YouTube creator", tagline: "Publishes twice a week for an audience of 800k" },
    goals: [
      { id: "tyler-25k", title: "Reach $25k/month ad and sponsor revenue", targetDate: "2027-03-31", notes: "Balance sponsors and audience trust." },
      { id: "tyler-batch", title: "Batch four videos before travel", targetDate: "2026-12-26", notes: "Two filmed, one rough cut, one unstarted." },
    ],
    issues: [
      { id: "tyler-editor", title: "Recover two videos after editor missed deadline", description: "Publishing cadence is two videos behind.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Production" },
      { id: "tyler-brief", title: "Clarify brand-deal revision brief", description: "Sponsor feedback conflicts with approved concept.", dueDate: "2026-12-25", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Sponsors" },
      { id: "tyler-comments", title: "Triage comments and DMs after launch", description: "Volume is overwhelming; identify real support issues.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Community" },
      { id: "tyler-studio", title: "Reorganize studio B-roll library", description: "Do after travel.", dueDate: null, reviewDate: "2027-01-18", state: "dormant", overdue: false, area: "Archive" },
    ],
    calendar: [
      { id: "tyler-sponsor", summary: "Sponsor revision review", start: "2026-12-24T15:00:00-08:00", end: "2026-12-24T16:00:00-08:00", location: "Zoom", description: "Overlaps final travel video shoot." },
      { id: "tyler-shoot", summary: "Final pre-travel video shoot", start: "2026-12-24T14:00:00-08:00", end: "2026-12-24T17:00:00-08:00", location: "Studio", description: "Production conflict." },
    ],
    capture: { input: "editor missed again + sponsor brief makes no sense", result: { kind: "issue", title: "Recover edit schedule and get sponsor brief clarified", dueDate: "2026-12-25", watchFor: "Editor delivery and sponsor clarification." } },
    continuity: { promise: "Pearl will watch for the editor upload and sponsor reply.", followUpAt: "2026-12-25T09:00:00-08:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["tyler-editor", "tyler-brief", "tyler-comments"], answer: "You're two videos behind after the editor miss, the sponsor revision brief needs clarification by Friday, and the launch comments/DMs need a bounded triage—not an endless inbox session." },
    driveFiles: [{ id: "tyler-brand-brief", name: "Arrowhead Press Sponsor Brief.pdf", modifiedTime: "2026-12-23T12:00:00-08:00", content: "Approved concept: creative workflow reset. Revision note requests an unrelated productivity-app comparison." }],
    integrations: [
      { id: "google-drive", accountLabel: "tyler@tylerkim.example", records: [{ scripts: 4, brandBriefs: 2 }] },
      { id: "github", accountLabel: "tylerkim/channel-site", records: [{ openPullRequests: 0, dependabotAlerts: 1 }] },
    ],
  }),
  core({
    id: "comedian-actor",
    identity: { displayName: "Samira Voss", email: "samira.performer@demo.pearl.test", primaryResidence: "Chicago, IL", timezone: "America/Chicago", role: "Comedian and Actor", tagline: "Tours weekends and auditions weekdays" },
    goals: [
      { id: "samira-pilot", title: "Book a pilot audition", targetDate: "2027-02-28", notes: "Track submissions, tapes, and callbacks." },
      { id: "samira-set", title: "Build a tight 15-minute festival set", targetDate: "2027-01-18", notes: "Current clean run is 11:40." },
    ],
    issues: [
      { id: "samira-agent", title: "Get agent submission status for two roles", description: "No confirmation after six days.", dueDate: "2026-12-22", reviewDate: "2026-12-24", state: "active", overdue: true, area: "Acting" },
      { id: "samira-travel", title: "Resolve double-booked travel weekend", description: "Milwaukee show and Chicago callback window collide.", dueDate: "2026-12-26", reviewDate: "2026-12-24", state: "active", overdue: false, area: "Travel" },
      { id: "samira-headshots", title: "Rebook headshot photographer", description: "Photographer cancelled.", dueDate: "2026-12-28", reviewDate: "2026-12-26", state: "active", overdue: false, area: "Acting" },
      { id: "samira-podcast", title: "Sort guest-podcast pitches", description: "Pause until festival set is locked.", dueDate: null, reviewDate: "2027-01-25", state: "dormant", overdue: false, area: "Comedy" },
    ],
    calendar: [
      { id: "samira-milwaukee", summary: "Milwaukee feature set", start: "2026-12-26T18:00:00-06:00", end: "2026-12-26T23:00:00-06:00", location: "Milwaukee, WI", description: "Travel overlaps callback hold." },
      { id: "samira-callback", summary: "Hold — pilot callback", start: "2026-12-26T16:00:00-06:00", end: "2026-12-26T19:00:00-06:00", location: "Chicago, IL", description: "Split-career calendar conflict." },
    ],
    capture: { input: "agent hasn't submitted + photographer flaked", result: { kind: "issue", title: "Get role-submission status and rebook headshots", dueDate: "2026-12-28", watchFor: "Agent confirmation and photographer availability." } },
    continuity: { promise: "Pearl will watch for the agent response and headshot availability.", followUpAt: "2026-12-25T10:00:00-06:00", status: "watching" },
    bearings: { prompt: "Hey Pearl, what needs my attention this week?", issueIds: ["samira-agent", "samira-travel", "samira-headshots"], answer: "Your agent still hasn't confirmed two role submissions, Saturday's Milwaukee show conflicts with a Chicago callback hold, and the cancelled headshot session needs rebooking." },
  }),
];

export const DEMO_ACCOUNT_FIXTURES: Readonly<Record<DemoAccountId, DemoAccountFixture>> =
  Object.fromEntries(
    [
      PHOTOGRAPHER_DEMO,
      RESTAURATEUR_DEMO,
      BRAND_OWNER_DEMO,
      MUSICIAN_DEMO,
      THERAPIST_DEMO,
      ...coreOnlyFixtures,
    ].map((fixture) => [fixture.id, fixture]),
  ) as Readonly<Record<DemoAccountId, DemoAccountFixture>>;

export const DEMO_ACCOUNT_LIST = DEMO_ACCOUNT_IDS.map(
  (id) => DEMO_ACCOUNT_FIXTURES[id],
);

export function isDemoAccountId(value: string): value is DemoAccountId {
  return (DEMO_ACCOUNT_IDS as readonly string[]).includes(value);
}

export function demoAccountByEmail(email: string): DemoAccountFixture | null {
  const normalized = email.trim().toLowerCase();
  return (
    DEMO_ACCOUNT_LIST.find(
      (fixture) => fixture.identity.email.toLowerCase() === normalized,
    ) ?? null
  );
}
