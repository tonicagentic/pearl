/**
 * Deterministic in-memory fixture toolset for quick-chat Tier 1 evals & benchmarks.
 *
 * Clones each tool's exact `description` and `inputSchema` from production
 * `createLocalChatTools` and substitutes only `execute`, so evals always see
 * the exact production tool surface without touching DB, OAuth, or external APIs.
 */

import { tool, type Tool, type ToolSet } from "ai";

import {
  buildNotConnectedToolResult,
  getQuickConnectionPrompt,
} from "@/lib/chat/connection-prompt";
import type {
  QuickJobHandoffProposal,
  QuickJobSpecialist,
  QuickStartedSession,
} from "@/lib/chat/job-handoff";
import { createLocalChatTools } from "@/lib/chat/local-chat-tools";

export type QuickFixtureAccount = {
  readonly id: string;
  readonly emailLabel: string;
  readonly nickname?: string | null;
};

export type QuickFixtureEmailThread = {
  readonly id: string;
  readonly mailboxId?: string;
  readonly subject: string;
  readonly from: string;
  readonly date: string;
  readonly snippet: string;
  readonly unread?: boolean;
  readonly messages: readonly {
    readonly id: string;
    readonly from: string;
    readonly to: string;
    readonly date: string;
    readonly subject: string;
    readonly bodyText: string;
  }[];
};

export type QuickFixtureCalendarEvent = {
  readonly id: string;
  readonly calendarId?: string;
  readonly summary: string;
  readonly start: string;
  readonly end: string;
  readonly location?: string;
  readonly description?: string;
  readonly attendees?: readonly string[];
};

export type QuickFixtureProject = {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly priority: string | null;
  readonly targetDate: string | null;
  readonly openIssueCount: number;
};

export type QuickFixtureGoal = {
  readonly id: string;
  readonly title: string;
  readonly status: "active" | "done";
  readonly targetDate: string | null;
  readonly notes: string | null;
  readonly projectId: string | null;
  readonly projectName: string | null;
};

export type QuickFixtureIssue = {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly area: string;
  readonly state: "active" | "dormant" | "resolved";
  readonly dueDate: string | null;
  readonly reviewDate: string | null;
  readonly overdue: boolean;
};

export type QuickFixtureProjectFile = {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly slug: string;
  readonly pathname: string;
  readonly markdown: string;
};

export type QuickFixtureWikiPage = {
  readonly id: string;
  readonly title: string;
  readonly parentId: string | null;
  readonly markdown: string;
};

export type QuickFixtureRoutineArea = {
  readonly id: string;
  readonly name: string;
  readonly routines: readonly {
    readonly id: string;
    readonly name: string;
    readonly cadence: string;
    readonly lastDoneAt: string | null;
  }[];
};

export type QuickFixtureFinanceAccount = {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly source: string;
  readonly sourceLabel: string;
  readonly currency: string;
  readonly balance: number;
  readonly balanceLabel: string;
  readonly institutionName: string;
  readonly inboxCount: number;
};

export type QuickFixtureFinanceTransaction = {
  readonly id: string;
  readonly date: string;
  readonly memo: string;
  readonly merchant: string;
  readonly amount: number;
  readonly amountLabel: string;
  readonly type: "expense" | "income";
  readonly accountId: string;
  readonly accountName: string;
  readonly category: {
    readonly name: string;
    readonly groupName: string;
    readonly slug: string;
  } | null;
  readonly bill: string | null;
  readonly pending: boolean;
  readonly status: "inbox" | "cleared";
};

export type QuickFixtureSpendSummary = {
  readonly year: number;
  readonly month: number;
  readonly label: string;
  readonly totalSpent: number;
  readonly totalSpentLabel: string;
  readonly inboxSpent: number;
  readonly inboxSpentLabel: string;
  readonly groups: readonly { readonly name: string; readonly amount: number }[];
  readonly categories: readonly {
    readonly name: string;
    readonly groupName: string;
    readonly amount: number;
  }[];
  readonly billsMonthlyBurn: number;
  readonly billsMonthlyBurnLabel: string;
  readonly billsMonthPaid: number;
  readonly billsMonthPaidLabel: string;
  readonly topBills: readonly {
    readonly name: string;
    readonly amountLabel: string;
    readonly monthlyExpectedLabel: string;
    readonly cadence: string;
    readonly nextDateLabel: string;
    readonly categoryName: string;
  }[];
};

export type QuickFixtureDriveFile = {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly modifiedTime: string;
  readonly content: string;
};

export type QuickFixtureState = {
  readonly chatProjectId?: string | null;
  readonly mailConnected?: boolean;
  readonly mailAccounts?: readonly QuickFixtureAccount[];
  readonly mailThreads?: readonly QuickFixtureEmailThread[];
  readonly mailLabels?: readonly {
    readonly id: string;
    readonly name: string;
    readonly messagesTotal?: number;
    readonly messagesUnread?: number;
    readonly threadsTotal?: number;
    readonly threadsUnread?: number;
  }[];
  readonly mailDrafts?: readonly {
    readonly id: string;
    readonly to: string;
    readonly subject: string;
    readonly body: string;
  }[];
  readonly calendarConnected?: boolean;
  readonly calendars?: readonly {
    readonly id: string;
    readonly summary: string;
    readonly primary?: boolean;
  }[];
  readonly calendarEvents?: readonly QuickFixtureCalendarEvent[];
  readonly driveConnected?: boolean;
  readonly driveFiles?: readonly QuickFixtureDriveFile[];
  readonly appleCalendarEnabled?: boolean;
  readonly appleCalendarEvents?: readonly {
    readonly id: string;
    readonly title: string;
    readonly calendarTitle: string;
    readonly start: string;
    readonly end: string;
    readonly location?: string;
  }[];
  readonly appleRemindersEnabled?: boolean;
  readonly appleReminders?: readonly {
    readonly id: string;
    readonly title: string;
    readonly listTitle: string;
    readonly completed: boolean;
    readonly dueDate?: string | null;
  }[];
  readonly appleContactsEnabled?: boolean;
  readonly appleContacts?: readonly {
    readonly id: string;
    readonly name: string;
    readonly email?: string;
    readonly phone?: string;
    readonly company?: string;
  }[];
  readonly memories?: string[];
  readonly profile?: {
    readonly name: string;
    readonly homeCity: string;
    readonly timezone: string;
    readonly preferences: readonly string[];
  };
  readonly projects?: readonly QuickFixtureProject[];
  readonly goals?: readonly QuickFixtureGoal[];
  readonly issues?: readonly QuickFixtureIssue[];
  readonly projectFiles?: readonly QuickFixtureProjectFile[];
  readonly automations?: readonly {
    readonly id: string;
    readonly name: string;
    readonly enabled: boolean;
    readonly triggerKind: string;
    readonly scheduleSummary: string;
    readonly timezone: string;
  }[];
  readonly capabilities?: readonly {
    readonly id: string;
    readonly name: string;
    readonly kind: "skill" | "product" | "service";
    readonly status: "active" | "exploring" | "archived";
    readonly summary: string;
  }[];
  readonly routines?: readonly QuickFixtureRoutineArea[];
  readonly wikiPages?: readonly QuickFixtureWikiPage[];
  readonly githubConnected?: boolean;
  readonly githubRepos?: readonly {
    readonly fullName: string;
    readonly description: string;
    readonly defaultBranch: string;
    readonly private: boolean;
  }[];
  readonly githubFiles?: Readonly<Record<string, string>>;
  readonly githubIssues?: Readonly<
    Record<string, { readonly title: string; readonly state: string; readonly body: string }>
  >;
  readonly githubPrs?: Readonly<
    Record<
      string,
      {
        readonly title: string;
        readonly state: string;
        readonly draft: boolean;
        readonly body: string;
      }
    >
  >;
  readonly vercelConnected?: boolean;
  readonly vercelTeams?: readonly { readonly id: string; readonly slug: string; readonly name: string }[];
  readonly vercelProjects?: readonly {
    readonly id: string;
    readonly name: string;
    readonly framework: string;
    readonly domains: readonly string[];
  }[];
  readonly vercelDeployments?: readonly {
    readonly uid: string;
    readonly projectId: string;
    readonly state: string;
    readonly url: string;
    readonly createdAt: string;
  }[];
  readonly weatherByCity?: Readonly<
    Record<
      string,
      {
        readonly city: string;
        readonly tempF: number;
        readonly condition: string;
        readonly highF: number;
        readonly lowF: number;
      }
    >
  >;
  readonly webSearchResults?: readonly {
    readonly title: string;
    readonly url: string;
    readonly snippet: string;
  }[];
  readonly financesConnected?: boolean;
  readonly financeAccounts?: readonly QuickFixtureFinanceAccount[];
  readonly financeSpendSummary?: QuickFixtureSpendSummary;
  readonly financeTransactions?: readonly QuickFixtureFinanceTransaction[];
  readonly parallelApiConfigured?: boolean;
  readonly shoppingResults?: readonly Record<string, unknown>[];
  readonly flightResults?: readonly Record<string, unknown>[];
  readonly placeResults?: readonly Record<string, unknown>[];
  readonly hotelResults?: readonly Record<string, unknown>[];
  /** Optional per-tool error injection (returns `{ status: "error", error }`). */
  readonly toolErrors?: Readonly<Record<string, string>>;
};

export const DEFAULT_QUICK_FIXTURE_STATE: QuickFixtureState = {
  chatProjectId: "proj-pearl",
  mailConnected: true,
  mailAccounts: [
    { id: "mb-1", emailLabel: "alex@example.com", nickname: "Work" },
  ],
  mailThreads: [
    {
      id: "thr-invoice-4821",
      subject: "Invoice #4821 from Acme Design Studio",
      from: "billing@acmedesign.example",
      date: "2026-12-11T16:20:00Z",
      snippet: "Attached is invoice #4821 for $2,450 due December 20, 2026.",
      unread: true,
      messages: [
        {
          id: "msg-4821-1",
          from: "billing@acmedesign.example",
          to: "alex@example.com",
          date: "2026-12-11T16:20:00Z",
          subject: "Invoice #4821 from Acme Design Studio",
          bodyText:
            "Hi Alex,\n\nAttached is invoice #4821 for $2,450 covering December brand illustrations. Payment is due December 20, 2026.\n\nThanks,\nAcme Design Studio",
        },
      ],
    },
    {
      id: "thr-jordan-coffee",
      subject: "Reschedule Thursday sync?",
      from: "jordan@partner.example",
      date: "2026-12-12T09:10:00Z",
      snippet: "Could we push our Thursday 2pm sync to Friday morning at 10am?",
      unread: true,
      messages: [
        {
          id: "msg-jordan-1",
          from: "jordan@partner.example",
          to: "alex@example.com",
          date: "2026-12-12T09:10:00Z",
          subject: "Reschedule Thursday sync?",
          bodyText:
            "Hey Alex, my flight got moved. Could we push our Thursday 2pm sync to Friday morning at 10am PT?",
        },
      ],
    },
    {
      id: "thr-united-tokyo",
      subject: "United Airlines eTicket Confirmation — SFO to HND",
      from: "receipts@united.example",
      date: "2026-12-09T14:05:00Z",
      snippet: "Your United Airlines flight UA837 to Tokyo Haneda is confirmed.",
      unread: false,
      messages: [
        {
          id: "msg-united-1",
          from: "receipts@united.example",
          to: "alex@example.com",
          date: "2026-12-09T14:05:00Z",
          subject: "United Airlines eTicket Confirmation — SFO to HND",
          bodyText:
            "Thank you for choosing United.\n\nConfirmation Number: K7X9QP\nFlight: UA837\nRoute: San Francisco (SFO) → Tokyo Haneda (HND)\nDeparture: January 14, 2027 at 11:20 AM PT\nSeat: 14A\nTotal Paid: $1,148.00",
        },
      ],
    },
  ],
  mailLabels: [
    { id: "INBOX", name: "INBOX" },
    { id: "STARRED", name: "STARRED" },
    { id: "Label_1", name: "Invoices" },
  ],
  mailDrafts: [
    {
      id: "dr-1",
      to: "maya@studio.example",
      subject: "Q1 launch timeline",
      body: "Sharing the draft Q1 timeline for review.",
    },
  ],
  calendarConnected: true,
  calendars: [
    { id: "primary", summary: "Alex (Work)", primary: true },
    { id: "personal", summary: "Personal" },
  ],
  calendarEvents: [
    {
      id: "evt-standup",
      calendarId: "primary",
      summary: "Design Review with Sam",
      start: "2026-12-13T10:00:00-07:00",
      end: "2026-12-13T10:45:00-07:00",
      location: "Zoom",
      attendees: ["alex@example.com", "sam@example.com"],
    },
    {
      id: "evt-dentist",
      calendarId: "primary",
      summary: "Dentist Appointment",
      start: "2026-12-14T14:30:00-07:00",
      end: "2026-12-14T15:30:00-07:00",
      location: "450 Sutter St, San Francisco",
    },
  ],
  driveConnected: true,
  driveFiles: [
    {
      id: "drv-q1-budget",
      name: "Q1 2027 Operating Budget",
      mimeType: "application/vnd.google-apps.spreadsheet",
      modifiedTime: "2026-12-10T18:00:00Z",
      content: "Category,Budget\nInfrastructure,4200\nDesign,2500\nMarketing,1800",
    },
    {
      id: "drv-q2-launch",
      name: "Q2 Product Launch Plan",
      mimeType: "application/vnd.google-apps.document",
      modifiedTime: "2026-12-11T15:30:00Z",
      content:
        "# Q2 Product Launch Plan\n\n- Target launch date: April 15, 2027\n- Beta cohort cap: 250 design partners\n- Launch owner: Sam Rivera\n- Pricing tier: $29/mo Pro plan\n",
    },
  ],
  appleCalendarEnabled: true,
  appleCalendarEvents: [
    {
      id: "aevt-1",
      title: "Dinner with Mom",
      calendarTitle: "Family",
      start: "2026-12-13T18:30:00-07:00",
      end: "2026-12-13T20:30:00-07:00",
      location: "Nopa",
    },
  ],
  appleRemindersEnabled: true,
  appleReminders: [
    {
      id: "rem-1",
      title: "Pick up espresso beans",
      listTitle: "Errands",
      completed: false,
      dueDate: "2026-12-13",
    },
    {
      id: "rem-2",
      title: "Renew passport",
      listTitle: "Personal",
      completed: false,
      dueDate: "2026-12-28",
    },
  ],
  appleContactsEnabled: true,
  appleContacts: [
    {
      id: "cnt-1",
      name: "Sam Rivera",
      email: "sam@example.com",
      phone: "+1-415-555-0194",
      company: "Northstar Labs",
    },
  ],
  memories: [
    "Prefers concise bullet points without filler.",
    "Lives in San Francisco and trains for half-marathons.",
  ],
  profile: {
    name: "Alex Chen",
    homeCity: "San Francisco, CA",
    timezone: "America/Los_Angeles",
    preferences: ["concise replies", "metric running splits"],
  },
  projects: [
    {
      id: "proj-pearl",
      name: "Pearl Launch",
      status: "active",
      priority: "high",
      targetDate: "2027-01-15",
      openIssueCount: 2,
    },
    {
      id: "proj-album",
      name: "Winter EP",
      status: "active",
      priority: "medium",
      targetDate: "2027-03-01",
      openIssueCount: 1,
    },
  ],
  goals: [
    {
      id: "goal-1",
      title: "Ship Pearl mobile v1.2",
      status: "active",
      targetDate: "2027-01-15",
      notes: "Focus on chat latency and onboarding",
      projectId: "proj-pearl",
      projectName: "Pearl Launch",
    },
    {
      id: "goal-2",
      title: "Run sub-1:40 half marathon",
      status: "active",
      targetDate: "2027-04-10",
      notes: null,
      projectId: null,
      projectName: null,
    },
  ],
  issues: [
    {
      id: "iss-1",
      title: "Finalize Apple Push certificate renewal",
      description: "Expires Jan 5",
      area: "Engineering › Mobile",
      state: "active",
      dueDate: "2026-12-18",
      reviewDate: null,
      overdue: false,
    },
    {
      id: "iss-2",
      title: "Pay Q4 estimated tax voucher",
      description: null,
      area: "Personal › Finance",
      state: "active",
      dueDate: "2026-12-10",
      reviewDate: null,
      overdue: true,
    },
  ],
  projectFiles: [
    {
      id: "art-launch-plan",
      projectId: "proj-pearl",
      title: "Launch Checklist",
      slug: "launch-checklist",
      pathname: "/workspace/docs/plans/launch-checklist.md",
      markdown:
        "# Launch Checklist\n\n- Verify iOS TestFlight build 42\n- Confirm ZDR gateway policy\n- Send beta invite to 25 design partners\n",
    },
  ],
  automations: [
    {
      id: "auto-1",
      name: "Weekday Morning Brief",
      enabled: true,
      triggerKind: "schedule",
      scheduleSummary: "Weekdays at 7:30 AM",
      timezone: "America/Los_Angeles",
    },
  ],
  capabilities: [
    {
      id: "cap-1",
      name: "AI Product Architecture Advisory",
      kind: "service",
      status: "active",
      summary: "Fractional product & agent design advisory for seed startups.",
    },
  ],
  wikiPages: [
    {
      id: "wiki-deploy",
      title: "Production Deploy Runbook",
      parentId: null,
      markdown:
        "# Production Deploy Runbook\n\n1. Run `pnpm typecheck` and `pnpm test`.\n2. Verify preview deployment on Vercel.\n3. Promote via Vercel CLI.\n",
    },
    {
      id: "wiki-travel",
      title: "Japan Packing Notes",
      parentId: null,
      markdown: "# Japan Packing Notes\n\n- Suica in Apple Wallet\n- Compact umbrella\n",
    },
  ],
  githubConnected: true,
  githubRepos: [
    {
      fullName: "alexchen/pearl",
      description: "Personal assistant app built on Next.js and Expo",
      defaultBranch: "main",
      private: true,
    },
  ],
  githubFiles: {
    "alexchen/pearl:README.md":
      "# Pearl\n\nPersonal assistant for thinking, research, and daily ops.",
  },
  githubIssues: {
    "alexchen/pearl#14": {
      title: "Quick path latency spikes on cold start",
      state: "open",
      body: "Investigate p90 TTFT exceeding 900ms on cold turns.",
    },
  },
  githubPrs: {
    "alexchen/pearl#27": {
      title: "Add quick-path eval harness",
      state: "open",
      draft: true,
      body: "Introduces Tier 1 and Tier 2 quick-path evals.",
    },
  },
  vercelConnected: true,
  vercelTeams: [{ id: "team_pearl", slug: "pearl-hq", name: "Pearl HQ" }],
  vercelProjects: [
    {
      id: "prj_pearl_web",
      name: "pearl-web",
      framework: "nextjs",
      domains: ["pearl.app", "www.pearl.app"],
    },
  ],
  vercelDeployments: [
    {
      uid: "dpl_991",
      projectId: "prj_pearl_web",
      state: "READY",
      url: "https://pearl-web-991.vercel.app",
      createdAt: "2026-12-12T11:00:00Z",
    },
  ],
  weatherByCity: {
    "san francisco": {
      city: "San Francisco",
      tempF: 61,
      condition: "Partly cloudy",
      highF: 64,
      lowF: 52,
    },
    tokyo: {
      city: "Tokyo",
      tempF: 54,
      condition: "Clear",
      highF: 58,
      lowF: 45,
    },
  },
  webSearchResults: [
    {
      title: "Next.js 16 Release Notes",
      url: "https://nextjs.org/blog/next-16",
      snippet:
        "Next.js 16 introduces stable Turbopack builds, Cache Components, and improved routing.",
    },
  ],
  financesConnected: true,
  financeAccounts: [
    {
      id: "acct-chase-csr",
      name: "Sapphire Reserve (...4912)",
      type: "credit",
      source: "plaid",
      sourceLabel: "Plaid",
      currency: "USD",
      balance: -2140.35,
      balanceLabel: "$2,140.35",
      institutionName: "Chase",
      inboxCount: 2,
    },
    {
      id: "acct-mercury-chk",
      name: "Mercury Checking (...8801)",
      type: "checking",
      source: "plaid",
      sourceLabel: "Plaid",
      currency: "USD",
      balance: 18420.0,
      balanceLabel: "$18,420.00",
      institutionName: "Mercury",
      inboxCount: 0,
    },
    {
      id: "acct-sofi-sav",
      name: "SoFi High-Yield Savings (...3310)",
      type: "savings",
      source: "plaid",
      sourceLabel: "Plaid",
      currency: "USD",
      balance: 42500.0,
      balanceLabel: "$42,500.00",
      institutionName: "SoFi",
      inboxCount: 0,
    },
  ],
  financeSpendSummary: {
    year: 2026,
    month: 12,
    label: "December 2026",
    totalSpent: 4280.5,
    totalSpentLabel: "$4,280.50",
    inboxSpent: 164.2,
    inboxSpentLabel: "$164.20",
    groups: [
      { name: "Food & Dining", amount: 1410.0 },
      { name: "Travel", amount: 1290.0 },
      { name: "Software & Subscriptions", amount: 642.5 },
      { name: "Home & Utilities", amount: 538.0 },
      { name: "Shopping", amount: 235.8 },
    ],
    categories: [
      { name: "Flights & Lodging", groupName: "Travel", amount: 1148.0 },
      { name: "Restaurants", groupName: "Food & Dining", amount: 810.0 },
      { name: "Groceries", groupName: "Food & Dining", amount: 600.0 },
      { name: "SaaS & AI Tools", groupName: "Software & Subscriptions", amount: 642.5 },
      { name: "Internet & Phone", groupName: "Home & Utilities", amount: 218.0 },
      { name: "Utilities", groupName: "Home & Utilities", amount: 320.0 },
    ],
    billsMonthlyBurn: 412.0,
    billsMonthlyBurnLabel: "$412.00",
    billsMonthPaid: 304.0,
    billsMonthPaidLabel: "$304.00",
    topBills: [
      {
        name: "Figma Professional",
        amountLabel: "$45.00",
        monthlyExpectedLabel: "$45.00",
        cadence: "monthly",
        nextDateLabel: "Jan 1, 2027",
        categoryName: "SaaS & AI Tools",
      },
      {
        name: "Linear Plus",
        amountLabel: "$24.00",
        monthlyExpectedLabel: "$24.00",
        cadence: "monthly",
        nextDateLabel: "Jan 3, 2027",
        categoryName: "SaaS & AI Tools",
      },
      {
        name: "Comcast Xfinity Fiber",
        amountLabel: "$95.00",
        monthlyExpectedLabel: "$95.00",
        cadence: "monthly",
        nextDateLabel: "Dec 18, 2026",
        categoryName: "Internet & Phone",
      },
      {
        name: "Verizon Wireless",
        amountLabel: "$123.00",
        monthlyExpectedLabel: "$123.00",
        cadence: "monthly",
        nextDateLabel: "Dec 22, 2026",
        categoryName: "Internet & Phone",
      },
      {
        name: "NYT All Access",
        amountLabel: "$17.00",
        monthlyExpectedLabel: "$17.00",
        cadence: "monthly",
        nextDateLabel: "Dec 27, 2026",
        categoryName: "SaaS & AI Tools",
      },
    ],
  },
  financeTransactions: [
    {
      id: "tx-1",
      date: "2026-12-11",
      memo: "WHOLE FOODS MARKET #1024",
      merchant: "Whole Foods Market",
      amount: 142.85,
      amountLabel: "$142.85",
      type: "expense",
      accountId: "acct-chase-csr",
      accountName: "Sapphire Reserve (...4912)",
      category: { name: "Groceries", groupName: "Food & Dining", slug: "groceries" },
      bill: null,
      pending: false,
      status: "cleared",
    },
    {
      id: "tx-2",
      date: "2026-12-10",
      memo: "BLUE BOTTLE COFFEE FERRY BLDG",
      merchant: "Blue Bottle Coffee",
      amount: 14.5,
      amountLabel: "$14.50",
      type: "expense",
      accountId: "acct-chase-csr",
      accountName: "Sapphire Reserve (...4912)",
      category: { name: "Restaurants", groupName: "Food & Dining", slug: "restaurants" },
      bill: null,
      pending: false,
      status: "cleared",
    },
    {
      id: "tx-3",
      date: "2026-12-09",
      memo: "UNITED AIRLINES 0162441982",
      merchant: "United Airlines",
      amount: 1148.0,
      amountLabel: "$1,148.00",
      type: "expense",
      accountId: "acct-chase-csr",
      accountName: "Sapphire Reserve (...4912)",
      category: { name: "Flights & Lodging", groupName: "Travel", slug: "flights-lodging" },
      bill: null,
      pending: false,
      status: "cleared",
    },
    {
      id: "tx-4",
      date: "2026-12-05",
      memo: "FIGMA INC SUBSCRIPTION",
      merchant: "Figma",
      amount: 45.0,
      amountLabel: "$45.00",
      type: "expense",
      accountId: "acct-chase-csr",
      accountName: "Sapphire Reserve (...4912)",
      category: { name: "SaaS & AI Tools", groupName: "Software & Subscriptions", slug: "saas" },
      bill: "Figma Professional",
      pending: false,
      status: "cleared",
    },
    {
      id: "tx-5",
      date: "2026-12-04",
      memo: "BLUE BOTTLE COFFEE MINT PLAZA",
      merchant: "Blue Bottle Coffee",
      amount: 11.75,
      amountLabel: "$11.75",
      type: "expense",
      accountId: "acct-chase-csr",
      accountName: "Sapphire Reserve (...4912)",
      category: { name: "Restaurants", groupName: "Food & Dining", slug: "restaurants" },
      bill: null,
      pending: false,
      status: "cleared",
    },
    {
      id: "tx-6",
      date: "2026-12-12",
      memo: "SQ *TARTINE BAKERY SF",
      merchant: "Tartine Bakery",
      amount: 48.2,
      amountLabel: "$48.20",
      type: "expense",
      accountId: "acct-chase-csr",
      accountName: "Sapphire Reserve (...4912)",
      category: null,
      bill: null,
      pending: true,
      status: "inbox",
    },
    {
      id: "tx-7",
      date: "2026-12-11",
      memo: "REI.COM ONLINE ORDER",
      merchant: "REI",
      amount: 116.0,
      amountLabel: "$116.00",
      type: "expense",
      accountId: "acct-chase-csr",
      accountName: "Sapphire Reserve (...4912)",
      category: null,
      bill: null,
      pending: false,
      status: "inbox",
    },
  ],
  parallelApiConfigured: true,
  shoppingResults: [
    {
      title: "Herman Miller Sayl Ergonomic Chair",
      merchant: "Herman Miller",
      price: 795,
      currency: "USD",
      rating: 4.7,
      inStock: true,
      url: "https://store.hermanmiller.example/sayl",
    },
    {
      title: "Branch Ergonomic Chair Pro",
      merchant: "Branch Furniture",
      price: 499,
      currency: "USD",
      rating: 4.6,
      inStock: true,
      url: "https://branchfurniture.example/ergonomic-pro",
    },
    {
      title: "Steelcase Series 1 Office Chair",
      merchant: "Steelcase",
      price: 479,
      currency: "USD",
      rating: 4.5,
      inStock: true,
      url: "https://steelcase.example/series-1",
    },
  ],
  flightResults: [
    {
      airline: "ANA (All Nippon Airways)",
      flightNumber: "NH7",
      origin: "SFO",
      destination: "HND",
      departTime: "2027-03-10T12:15:00-08:00",
      arriveTime: "2027-03-11T16:30:00+09:00",
      stops: 0,
      priceUsd: 890,
      cabin: "economy",
    },
    {
      airline: "Japan Airlines",
      flightNumber: "JL1",
      origin: "SFO",
      destination: "HND",
      departTime: "2027-03-10T13:10:00-08:00",
      arriveTime: "2027-03-11T17:25:00+09:00",
      stops: 0,
      priceUsd: 925,
      cabin: "economy",
    },
    {
      airline: "United Airlines",
      flightNumber: "UA837",
      origin: "SFO",
      destination: "HND",
      departTime: "2027-03-10T11:20:00-08:00",
      arriveTime: "2027-03-11T15:35:00+09:00",
      stops: 0,
      priceUsd: 865,
      cabin: "economy",
    },
  ],
  placeResults: [
    {
      name: "Foreign Cinema",
      address: "2534 Mission St, San Francisco, CA",
      rating: 4.6,
      priceLevel: "$$$",
      openNow: true,
      category: "Californian Restaurant",
    },
    {
      name: "Tartine Manufactory",
      address: "595 Alabama St, San Francisco, CA",
      rating: 4.5,
      priceLevel: "$$",
      openNow: true,
      category: "Bakery & Cafe",
    },
    {
      name: "Dandelion Chocolate",
      address: "740 Valencia St, San Francisco, CA",
      rating: 4.7,
      priceLevel: "$$",
      openNow: true,
      category: "Cafe & Chocolate",
    },
  ],
  hotelResults: [
    {
      name: "Ace Hotel Kyoto",
      neighborhood: "Nakagyo Ward, Kyoto",
      nightlyRateUsd: 265,
      rating: 4.7,
      amenities: ["Wi-Fi", "Restaurant", "Fitness Center"],
    },
    {
      name: "The Shinmonzen",
      neighborhood: "Gion, Kyoto",
      nightlyRateUsd: 490,
      rating: 4.9,
      amenities: ["Wi-Fi", "Balcony", "Concierge"],
    },
    {
      name: "Hotel The Mitsui Kyoto",
      neighborhood: "Nijo Castle, Kyoto",
      nightlyRateUsd: 410,
      rating: 4.8,
      amenities: ["Onsen Spa", "Garden", "Wi-Fi"],
    },
  ],
};

function mergeState(overrides?: Partial<QuickFixtureState>): QuickFixtureState {
  return {
    ...DEFAULT_QUICK_FIXTURE_STATE,
    ...overrides,
    memories: [...(overrides?.memories ?? DEFAULT_QUICK_FIXTURE_STATE.memories ?? [])],
  };
}

export type QuickFixtureToolHandlers = Record<
  string,
  (args: Record<string, unknown>) => Promise<unknown>
>;

/**
 * Build the schema-locked fixture toolset + mutable state inspection handle
 * for one quick-chat eval scenario.
 */
export function createQuickEvalTools(overrides?: Partial<QuickFixtureState>): {
  readonly tools: ToolSet;
  readonly state: QuickFixtureState;
  readonly patchState: (patch: Partial<QuickFixtureState>) => void;
  readonly createdDrafts: Array<{ to: string; subject: string; body: string }>;
  readonly startedSessions: QuickStartedSession[];
  readonly memories: string[];
  readonly toolNames: readonly string[];
} {
  const state: QuickFixtureState = mergeState(overrides);
  const memories = [...(state.memories ?? [])];
  const createdDrafts: Array<{ to: string; subject: string; body: string }> = [];
  const startedSessions: QuickStartedSession[] = [];
  const mutableIssues = [...(state.issues ?? [])];
  const mutableGoals = [...(state.goals ?? [])];
  const mutableWikiPages = [...(state.wikiPages ?? [])];
  const mutableCalendarEvents = [...(state.calendarEvents ?? [])];
  const mutableAppleReminders = [...(state.appleReminders ?? [])];
  const mutableAppleCalendarEvents = [...(state.appleCalendarEvents ?? [])];

  const patchState = (patch: Partial<QuickFixtureState>) => {
    Object.assign(state, patch);
    if (patch.memories) {
      memories.splice(0, memories.length, ...patch.memories);
    }
    if (patch.issues) {
      mutableIssues.splice(0, mutableIssues.length, ...patch.issues);
    }
    if (patch.goals) {
      mutableGoals.splice(0, mutableGoals.length, ...patch.goals);
    }
    if (patch.wikiPages) {
      mutableWikiPages.splice(0, mutableWikiPages.length, ...patch.wikiPages);
    }
    if (patch.calendarEvents) {
      mutableCalendarEvents.splice(
        0,
        mutableCalendarEvents.length,
        ...patch.calendarEvents,
      );
    }
    if (patch.appleReminders) {
      mutableAppleReminders.splice(
        0,
        mutableAppleReminders.length,
        ...patch.appleReminders,
      );
    }
    if (patch.appleCalendarEvents) {
      mutableAppleCalendarEvents.splice(
        0,
        mutableAppleCalendarEvents.length,
        ...patch.appleCalendarEvents,
      );
    }
  };

  const prodTools = createLocalChatTools({
    userId: "eval-fixture-user",
    authMode: "local",
    chatProjectId: state.chatProjectId ?? null,
  }) as Record<string, Tool<unknown, unknown>>;

  const checkInjectedError = (toolName: string) => {
    const err = state.toolErrors?.[toolName];
    return err ? { status: "error" as const, error: err } : null;
  };

  const mailDisconnected = () =>
    state.mailConnected === false ? buildNotConnectedToolResult("gmail") : null;

  const calendarDisconnected = () =>
    state.calendarConnected === false
      ? buildNotConnectedToolResult("calendar")
      : null;

  const driveDisconnected = () =>
    state.driveConnected === false
      ? buildNotConnectedToolResult("drive")
      : null;

  const githubDisconnected = () =>
    state.githubConnected === false
      ? buildNotConnectedToolResult("github")
      : null;

  const vercelDisconnected = () =>
    state.vercelConnected === false
      ? buildNotConnectedToolResult("vercel")
      : null;

  const financesDisconnected = () =>
    state.financesConnected === false
      ? buildNotConnectedToolResult("finances")
      : null;

  const handlers: QuickFixtureToolHandlers = {
    escalate: async () => ({ escalated: true }),

    list_mail_accounts: async () => {
      const err = checkInjectedError("list_mail_accounts") ?? mailDisconnected();
      if (err) return err;
      const accounts = state.mailAccounts ?? [];
      if (accounts.length === 0) {
        return {
          ...buildNotConnectedToolResult("gmail"),
          accounts: [],
          connect: getQuickConnectionPrompt("gmail"),
        };
      }
      return { status: "ok" as const, accounts };
    },

    list_google_accounts: async () => {
      const err =
        checkInjectedError("list_google_accounts") ?? mailDisconnected();
      if (err) return err;
      const accounts = (state.mailAccounts ?? []).map((account) => ({
        accountId: account.id,
        email: account.emailLabel,
        nickname: account.nickname ?? null,
        status: "connected" as const,
        detail: `Connected as ${account.emailLabel}.`,
        legacyConnectionIds: [],
      }));
      return {
        status: "ok" as const,
        accounts,
        ...(accounts.length === 0
          ? { connect: getQuickConnectionPrompt("gmail") }
          : {}),
      };
    },

    get_gmail_mailbox_stats: async () => {
      const err = checkInjectedError("get_gmail_mailbox_stats") ?? mailDisconnected();
      if (err) return err;
      const labels = state.mailLabels ?? [];
      const inbox = labels.find((label) => label.id === "INBOX" || label.name === "INBOX");
      const unread = labels.find((label) => label.id === "UNREAD" || label.name === "UNREAD");
      return {
        status: "ok" as const,
        accountId: state.mailAccounts?.[0]?.id ?? "mb-1",
        email: state.mailAccounts?.[0]?.emailLabel ?? "alex@example.com",
        stats: {
          mailboxUnreadMessages: unread?.messagesTotal ?? unread?.messagesUnread ?? null,
          mailboxUnreadThreads: unread?.threadsTotal ?? unread?.threadsUnread ?? null,
          inboxUnreadMessages: inbox?.messagesUnread ?? null,
          inboxUnreadThreads: inbox?.threadsUnread ?? null,
        },
      };
    },

    search_gmail_threads: async (input) => {
      const err = checkInjectedError("search_gmail_threads") ?? mailDisconnected();
      if (err) return err;
      const mailboxId =
        typeof input.mailboxId === "string" && input.mailboxId.trim()
          ? input.mailboxId.trim()
          : null;
      const query = String(input.query ?? "").toLowerCase();
      const threads = (state.mailThreads ?? []).filter((thr) => {
        if (mailboxId && thr.mailboxId && thr.mailboxId !== mailboxId) {
          return false;
        }
        if (!query) return true;
        if (query.includes("is:unread") && !thr.unread) return false;
        const cleaned = query
          .replace(/is:unread/g, "")
          .replace(/in:\S+/g, "")
          .replace(/newer_than:\S+/g, "")
          .replace(/older_than:\S+/g, "")
          .replace(/category:\S+/g, "")
          .replace(/from:/g, "")
          .trim();
        if (!cleaned) return true;
        const hay = `${thr.subject} ${thr.from} ${thr.snippet}`.toLowerCase();
        return cleaned.split(/\s+/).some((tok) => hay.includes(tok));
      });
      return {
        status: "ok" as const,
        accountId: state.mailAccounts?.[0]?.id ?? "mb-1",
        email: state.mailAccounts?.[0]?.emailLabel ?? "alex@example.com",
        threads: threads.map((t) => ({
          id: t.id,
          subject: t.subject,
          from: t.from,
          date: t.date,
          snippet: t.snippet,
        })),
      };
    },

    get_gmail_thread: async (input) => {
      const err = checkInjectedError("get_gmail_thread") ?? mailDisconnected();
      if (err) return err;
      const thr = (state.mailThreads ?? []).find((t) => t.id === input.threadId);
      if (!thr) return { status: "error" as const, error: "Thread not found." };
      return {
        status: "ok" as const,
        accountId: state.mailAccounts?.[0]?.id ?? "mb-1",
        email: state.mailAccounts?.[0]?.emailLabel ?? "alex@example.com",
        thread: thr,
      };
    },

    get_gmail_message: async (input) => {
      const err = checkInjectedError("get_gmail_message") ?? mailDisconnected();
      if (err) return err;
      for (const thr of state.mailThreads ?? []) {
        const msg = thr.messages.find((m) => m.id === input.messageId);
        if (msg) {
          return {
            status: "ok" as const,
            accountId: state.mailAccounts?.[0]?.id ?? "mb-1",
            email: state.mailAccounts?.[0]?.emailLabel ?? "alex@example.com",
            message: msg,
          };
        }
      }
      return { status: "error" as const, error: "Message not found." };
    },

    list_gmail_labels: async () => {
      const err = checkInjectedError("list_gmail_labels") ?? mailDisconnected();
      if (err) return err;
      return {
        status: "ok" as const,
        accountId: state.mailAccounts?.[0]?.id ?? "mb-1",
        email: state.mailAccounts?.[0]?.emailLabel ?? "alex@example.com",
        labels: state.mailLabels ?? [],
      };
    },

    list_gmail_drafts: async () => {
      const err = checkInjectedError("list_gmail_drafts") ?? mailDisconnected();
      if (err) return err;
      return {
        status: "ok" as const,
        accountId: state.mailAccounts?.[0]?.id ?? "mb-1",
        email: state.mailAccounts?.[0]?.emailLabel ?? "alex@example.com",
        drafts: [
          ...(state.mailDrafts ?? []),
          ...createdDrafts.map((d, i) => ({ id: `dr-new-${i + 1}`, ...d })),
        ],
      };
    },

    create_gmail_draft: async (input) => {
      const err = checkInjectedError("create_gmail_draft") ?? mailDisconnected();
      if (err) return err;
      const draft = {
        id: `dr-new-${createdDrafts.length + 1}`,
        to: String(input.to ?? ""),
        subject: String(input.subject ?? ""),
        body: String(input.body ?? ""),
      };
      createdDrafts.push({ to: draft.to, subject: draft.subject, body: draft.body });
      return {
        status: "ok" as const,
        accountId: state.mailAccounts?.[0]?.id ?? "mb-1",
        email: state.mailAccounts?.[0]?.emailLabel ?? "alex@example.com",
        draft,
      };
    },

    list_calendars: async () => {
      const err = checkInjectedError("list_calendars") ?? calendarDisconnected();
      if (err) return err;
      return { status: "ok" as const, calendars: state.calendars ?? [] };
    },

    list_calendar_events: async (input) => {
      const err = checkInjectedError("list_calendar_events") ?? calendarDisconnected();
      if (err) return err;
      const query = String(input.query ?? "").toLowerCase().trim();
      const events = mutableCalendarEvents.filter((e) => {
        if (!query) return true;
        return `${e.summary} ${e.location ?? ""} ${e.description ?? ""}`
          .toLowerCase()
          .includes(query);
      });
      return { status: "ok" as const, events };
    },

    get_calendar_event: async (input) => {
      const err = checkInjectedError("get_calendar_event") ?? calendarDisconnected();
      if (err) return err;
      const event = mutableCalendarEvents.find((e) => e.id === input.eventId);
      if (!event) return { status: "error" as const, error: "Event not found." };
      return { status: "ok" as const, event };
    },

    list_drive_files: async (input) => {
      const err = checkInjectedError("list_drive_files") ?? driveDisconnected();
      if (err) return err;
      const query = String(input.query ?? "").toLowerCase().trim();
      const files = (state.driveFiles ?? [])
        .filter((f) => !query || f.name.toLowerCase().includes(query))
        .map(({ content: _content, ...meta }) => meta);
      return { status: "ok" as const, files };
    },

    read_drive_file: async (input) => {
      const err = checkInjectedError("read_drive_file") ?? driveDisconnected();
      if (err) return err;
      const file = (state.driveFiles ?? []).find((f) => f.id === input.fileId);
      if (!file) return { status: "error" as const, error: "Drive file not found." };
      const { content, ...meta } = file;
      return {
        status: "ok" as const,
        file: meta,
        content,
        contentNote: null,
        truncated: false,
      };
    },

    transcribe_drive_audio: async (input) => {
      const err = checkInjectedError("transcribe_drive_audio") ?? driveDisconnected();
      if (err) return err;
      const file = (state.driveFiles ?? []).find((f) => f.id === input.fileId);
      if (!file) return { status: "error" as const, error: "Drive file not found." };
      return {
        status: "ok" as const,
        file: { id: file.id, name: file.name, mimeType: file.mimeType },
        transcript: file.content ?? "",
      };
    },

    list_apple_calendar_events: async (input) => {
      const err = checkInjectedError("list_apple_calendar_events");
      if (err) return err;
      if (state.appleCalendarEnabled === false) {
        return {
          ...buildNotConnectedToolResult(
            "apple_calendar",
            "Apple Calendar is not enabled yet. Enable it in Pearl iOS Settings → Apple Calendar.",
          ),
          events: [],
        };
      }
      const query = String(input.query ?? "").toLowerCase().trim();
      const events = mutableAppleCalendarEvents.filter(
        (e) => !query || `${e.title} ${e.calendarTitle}`.toLowerCase().includes(query),
      );
      return {
        status: "ok" as const,
        lastSyncedAt: "2026-12-12T12:00:00Z",
        events,
      };
    },

    list_apple_reminders: async (input) => {
      const err = checkInjectedError("list_apple_reminders");
      if (err) return err;
      if (state.appleRemindersEnabled === false) {
        return {
          ...buildNotConnectedToolResult(
            "apple_reminders",
            "Apple Reminders is not enabled yet. Enable it in Pearl iOS Settings → Apple Reminders.",
          ),
          reminders: [],
        };
      }
      const completed = input.completed ?? false;
      const query = String(input.query ?? "").toLowerCase().trim();
      const reminders = mutableAppleReminders.filter(
        (r) =>
          r.completed === completed &&
          (!query || `${r.title} ${r.listTitle}`.toLowerCase().includes(query)),
      );
      return {
        status: "ok" as const,
        lastSyncedAt: "2026-12-12T12:00:00Z",
        reminders,
      };
    },

    search_apple_contacts: async (input) => {
      const err = checkInjectedError("search_apple_contacts");
      if (err) return err;
      if (state.appleContactsEnabled === false) {
        return {
          ...buildNotConnectedToolResult(
            "apple_contacts",
            "Apple Contacts is not enabled yet. Enable it in Pearl iOS Settings → Apple Contacts.",
          ),
          contacts: [],
        };
      }
      const query = String(input.query ?? "").toLowerCase().trim();
      const contacts = (state.appleContacts ?? []).filter((c) =>
        `${c.name} ${c.email ?? ""} ${c.phone ?? ""} ${c.company ?? ""}`
          .toLowerCase()
          .includes(query),
      );
      return {
        status: "ok" as const,
        lastSyncedAt: "2026-12-12T12:00:00Z",
        contacts,
      };
    },

    web_search: async (input) => {
      const err = checkInjectedError("web_search");
      if (err) return err;
      const objective = String(
        input.objective ??
          input.query ??
          (Array.isArray(input.search_queries)
            ? input.search_queries.join(" ")
            : ""),
      );
      return {
        search_id: "par-eval-1",
        query: objective,
        results: (state.webSearchResults ?? []).map((r) => ({
          url: r.url,
          title: r.title,
          excerpts: [r.snippet],
          snippet: r.snippet,
        })),
      };
    },

    list_memories: async () => {
      const err = checkInjectedError("list_memories");
      if (err) return err;
      return {
        status: "ok" as const,
        entries: memories.map((text, index) => ({ index, text })),
      };
    },

    add_memory: async (input) => {
      const err = checkInjectedError("add_memory");
      if (err) return err;
      const text = String(input.text ?? "").trim();
      if (text) memories.push(text);
      return {
        status: "ok" as const,
        entries: memories.map((entry, index) => ({ index, text: entry })),
      };
    },

    update_memory: async (input) => {
      const err = checkInjectedError("update_memory");
      if (err) return err;
      const idx = Number(input.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= memories.length) {
        return { status: "error" as const, error: "Invalid memory index." };
      }
      memories[idx] = String(input.text ?? "").trim();
      return {
        status: "ok" as const,
        entries: memories.map((entry, index) => ({ index, text: entry })),
      };
    },

    remove_memory: async (input) => {
      const err = checkInjectedError("remove_memory");
      if (err) return err;
      const idx = Number(input.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= memories.length) {
        return { status: "error" as const, error: "Invalid memory index." };
      }
      memories.splice(idx, 1);
      return {
        status: "ok" as const,
        entries: memories.map((entry, index) => ({ index, text: entry })),
      };
    },

    list_goals: async (input) => {
      const err = checkInjectedError("list_goals");
      if (err) return err;
      const statusFilter = (input.status as string | undefined) ?? "active";
      let goals = [...mutableGoals];
      if (typeof input.projectId === "string" && input.projectId.trim()) {
        goals = goals.filter((g) => g.projectId === input.projectId);
      } else if (typeof input.projectName === "string" && input.projectName.trim()) {
        const name = input.projectName.trim().toLowerCase();
        goals = goals.filter((g) => g.projectName?.toLowerCase() === name);
      }
      if (statusFilter !== "all") {
        goals = goals.filter((g) => g.status === statusFilter);
      }
      return { status: "ok" as const, goals };
    },

    list_projects: async () => {
      const err = checkInjectedError("list_projects");
      if (err) return err;
      return { status: "ok" as const, projects: state.projects ?? [] };
    },

    list_issues: async (input) => {
      const err = checkInjectedError("list_issues");
      if (err) return err;
      const stateFilter = input.state as string | undefined;
      const issues = mutableIssues.filter(
        (i) => !stateFilter || i.state === stateFilter,
      );
      return { status: "ok" as const, issues };
    },

    list_project_files: async (input) => {
      const err = checkInjectedError("list_project_files");
      if (err) return err;
      const projectId =
        (typeof input.projectId === "string" && input.projectId.trim()) ||
        state.chatProjectId ||
        null;
      if (!projectId) {
        return {
          status: "error" as const,
          error: "No project given. Attach the chat to a project or pass projectId.",
          files: [] as const,
        };
      }
      const files = (state.projectFiles ?? [])
        .filter((f) => f.projectId === projectId)
        .map((f) => ({ id: f.id, title: f.title, pathname: f.pathname }));
      return { status: "ok" as const, projectId, files };
    },

    read_project_file: async (input) => {
      const err = checkInjectedError("read_project_file");
      if (err) return err;
      const projectId =
        (typeof input.projectId === "string" && input.projectId.trim()) ||
        state.chatProjectId ||
        null;
      if (!projectId) {
        return {
          status: "error" as const,
          error: "No project given. Attach the chat to a project or pass projectId.",
        };
      }
      const file = (state.projectFiles ?? []).find(
        (f) =>
          f.projectId === projectId &&
          ((typeof input.artifactId === "string" && f.id === input.artifactId.trim()) ||
            (typeof input.slug === "string" && f.slug === input.slug.trim())),
      );
      if (!file) {
        return {
          status: "error" as const,
          error: "File not found. Pass artifactId from list_project_files, or a slug.",
        };
      }
      return {
        status: "ok" as const,
        id: file.id,
        projectId,
        title: file.title,
        slug: file.slug,
        path: file.pathname,
        markdown: file.markdown,
      };
    },

    list_automations: async () => {
      const err = checkInjectedError("list_automations");
      if (err) return err;
      return { status: "ok" as const, automations: state.automations ?? [] };
    },

    list_capabilities: async (input) => {
      const err = checkInjectedError("list_capabilities");
      if (err) return err;
      const capabilities = (state.capabilities ?? []).filter((c) => {
        if (input.kind && c.kind !== input.kind) return false;
        if (input.status && c.status !== input.status) return false;
        return true;
      });
      return { status: "ok" as const, capabilities };
    },

    list_routines: async () => {
      const err = checkInjectedError("list_routines");
      if (err) return err;
      return {
        status: "ok" as const,
        areas: state.routines ?? [],
        templates: [],
      };
    },

    read_routine: async (input) => {
      const err = checkInjectedError("read_routine");
      if (err) return err;
      const areas = state.routines ?? [];
      for (const area of areas) {
        const routine = area.routines.find((candidate) => candidate.id === input.id);
        if (routine) {
          return {
            status: "ok" as const,
            routine: {
              kind: "routine" as const,
              areaId: area.id,
              areaName: area.name,
              ...routine,
            },
          };
        }
      }
      return { status: "error" as const, error: "Routine not found." };
    },

    list_wiki_pages: async () => {
      const err = checkInjectedError("list_wiki_pages");
      if (err) return err;
      return {
        status: "ok" as const,
        pages: mutableWikiPages.map((p) => ({
          id: p.id,
          title: p.title,
          parentId: p.parentId,
        })),
      };
    },

    search_wiki: async (input) => {
      const err = checkInjectedError("search_wiki");
      if (err) return err;
      const q = String(input.query ?? "").toLowerCase().trim();
      const hits = mutableWikiPages
        .filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.markdown.toLowerCase().includes(q),
        )
        .map((p) => ({
          id: p.id,
          title: p.title,
          snippet: p.markdown.slice(0, 140),
          parentId: p.parentId,
        }));
      return { status: "ok" as const, hits };
    },

    read_wiki_page: async (input) => {
      const err = checkInjectedError("read_wiki_page");
      if (err) return err;
      const page = mutableWikiPages.find((p) => p.id === input.pageId);
      if (!page) return { status: "error" as const, error: "Wiki page not found." };
      return { status: "ok" as const, page };
    },

    get_profile: async () => {
      const err = checkInjectedError("get_profile");
      if (err) return { success: false as const, error: err.error };
      return {
        success: true as const,
        profile: state.profile ?? null,
      };
    },

    search_github_repositories: async (input) => {
      const err =
        checkInjectedError("search_github_repositories") ?? githubDisconnected();
      if (err) return err;
      const q = String(input.query ?? "").toLowerCase().trim();
      const items = (state.githubRepos ?? []).filter(
        (r) =>
          !q ||
          `${r.fullName} ${r.description}`.toLowerCase().includes(q),
      );
      return { status: "ok" as const, totalCount: items.length, items };
    },

    get_github_file_contents: async (input) => {
      const err =
        checkInjectedError("get_github_file_contents") ?? githubDisconnected();
      if (err) return err;
      const key = `${input.owner}/${input.repo}:${input.path}`;
      const content = state.githubFiles?.[key];
      if (content === undefined) {
        return { status: "error" as const, error: "File not found in repository." };
      }
      return { status: "ok" as const, file: { path: input.path, content } };
    },

    get_github_issue: async (input) => {
      const err = checkInjectedError("get_github_issue") ?? githubDisconnected();
      if (err) return err;
      const key = `${input.owner}/${input.repo}#${input.issueNumber}`;
      const issue = state.githubIssues?.[key];
      if (!issue) return { status: "error" as const, error: "Issue not found." };
      return { status: "ok" as const, issue: { number: input.issueNumber, ...issue } };
    },

    get_github_pull_request: async (input) => {
      const err =
        checkInjectedError("get_github_pull_request") ?? githubDisconnected();
      if (err) return err;
      const key = `${input.owner}/${input.repo}#${input.pullNumber}`;
      const pull = state.githubPrs?.[key];
      if (!pull) return { status: "error" as const, error: "Pull request not found." };
      return { status: "ok" as const, pull: { number: input.pullNumber, ...pull } };
    },

    list_vercel_teams: async () => {
      const err = checkInjectedError("list_vercel_teams") ?? vercelDisconnected();
      if (err) return err;
      return {
        status: "ok" as const,
        username: "alexchen",
        teams: state.vercelTeams ?? [],
      };
    },

    list_vercel_projects: async () => {
      const err =
        checkInjectedError("list_vercel_projects") ?? vercelDisconnected();
      if (err) return err;
      return { status: "ok" as const, projects: state.vercelProjects ?? [] };
    },

    get_vercel_project: async (input) => {
      const err = checkInjectedError("get_vercel_project") ?? vercelDisconnected();
      if (err) return err;
      const project = (state.vercelProjects ?? []).find(
        (p) => p.id === input.projectId || p.name === input.projectId,
      );
      if (!project) return { status: "error" as const, error: "Project not found." };
      return { status: "ok" as const, project };
    },

    list_vercel_deployments: async (input) => {
      const err =
        checkInjectedError("list_vercel_deployments") ?? vercelDisconnected();
      if (err) return err;
      const deployments = (state.vercelDeployments ?? []).filter(
        (d) => !input.projectId || d.projectId === input.projectId,
      );
      return { status: "ok" as const, deployments };
    },

    get_vercel_deployment: async (input) => {
      const err =
        checkInjectedError("get_vercel_deployment") ?? vercelDisconnected();
      if (err) return err;
      const deployment = (state.vercelDeployments ?? []).find(
        (d) => d.uid === input.deploymentId,
      );
      if (!deployment) {
        return { status: "error" as const, error: "Deployment not found." };
      }
      return { status: "ok" as const, deployment };
    },

    list_vercel_project_domains: async (input) => {
      const err =
        checkInjectedError("list_vercel_project_domains") ?? vercelDisconnected();
      if (err) return err;
      const project = (state.vercelProjects ?? []).find(
        (p) => p.id === input.projectId || p.name === input.projectId,
      );
      if (!project) return { status: "error" as const, error: "Project not found." };
      return { status: "ok" as const, domains: project.domains };
    },

    get_weather: async (input) => {
      const err = checkInjectedError("get_weather");
      if (err) return { ok: false as const, error: err.error };
      const cityKey = String(input.city ?? "").trim().toLowerCase();
      const hit = state.weatherByCity?.[cityKey];
      if (!hit) {
        return {
          ok: true as const,
          city: String(input.city ?? ""),
          tempF: 68,
          condition: "Clear",
          highF: 72,
          lowF: 58,
        };
      }
      return { ok: true as const, ...hit };
    },

    propose_job_handoff: async (input) => {
      const err = checkInjectedError("propose_job_handoff");
      if (err) return err;
      const handoff: QuickJobHandoffProposal = {
        title: String(input.title ?? "Full Pearl Job").trim(),
        summary: String(input.summary ?? "").trim(),
        prompt: String(input.prompt ?? "").trim(),
        specialist:
          typeof input.specialist === "string"
            ? (input.specialist as QuickJobSpecialist)
            : null,
        projectId:
          typeof input.projectId === "string"
            ? input.projectId
            : state.chatProjectId ?? null,
        reason: String(input.reason ?? "").trim(),
      };
      return { status: "proposal_ready" as const, handoff };
    },

    start_eve_session: async (input) => {
      const err = checkInjectedError("start_eve_session");
      if (err) return err;
      const chatId = `chat-job-${startedSessions.length + 1}`;
      const session: QuickStartedSession = {
        chatId,
        href: `/chat/${chatId}`,
        title: String(input.title ?? "Pearl Job").trim(),
        specialist:
          typeof input.specialist === "string"
            ? (input.specialist as QuickJobSpecialist)
            : null,
      };
      startedSessions.push(session);
      return {
        status: "started" as const,
        chatId: session.chatId,
        href: session.href,
        title: session.title,
        session,
      };
    },

    search_shopping: async (input) => {
      const err = checkInjectedError("search_shopping");
      if (err) return err;
      if (state.parallelApiConfigured === false) {
        return {
          status: "fallback_to_web_search" as const,
          error: "PARALLEL_API_KEY missing; call web_search instead.",
        };
      }
      const maxPrice =
        typeof input.maxPrice === "number" ? input.maxPrice : Infinity;
      const results = (state.shoppingResults ?? []).filter(
        (item) =>
          typeof item.price !== "number" || item.price <= maxPrice,
      );
      return { status: "ok" as const, results };
    },

    search_flights: async (input) => {
      const err = checkInjectedError("search_flights");
      if (err) return err;
      if (state.parallelApiConfigured === false) {
        return {
          status: "fallback_to_web_search" as const,
          error: "PARALLEL_API_KEY missing; call web_search instead.",
        };
      }
      const maxStops =
        typeof input.maxStops === "number" ? input.maxStops : Infinity;
      const results = (state.flightResults ?? []).filter(
        (f) => typeof f.stops !== "number" || f.stops <= maxStops,
      );
      return { status: "ok" as const, results };
    },

    search_places: async () => {
      const err = checkInjectedError("search_places");
      if (err) return err;
      if (state.parallelApiConfigured === false) {
        return {
          status: "fallback_to_web_search" as const,
          error: "PARALLEL_API_KEY missing; call web_search instead.",
        };
      }
      return { status: "ok" as const, results: state.placeResults ?? [] };
    },

    search_hotels: async (input) => {
      const err = checkInjectedError("search_hotels");
      if (err) return err;
      if (state.parallelApiConfigured === false) {
        return {
          status: "fallback_to_web_search" as const,
          error: "PARALLEL_API_KEY missing; call web_search instead.",
        };
      }
      const maxNight =
        typeof input.maxPricePerNight === "number"
          ? input.maxPricePerNight
          : Infinity;
      const results = (state.hotelResults ?? []).filter(
        (h) =>
          typeof h.nightlyRateUsd !== "number" || h.nightlyRateUsd <= maxNight,
      );
      return { status: "ok" as const, results };
    },

    list_finance_accounts: async () => {
      const err =
        checkInjectedError("list_finance_accounts") ?? financesDisconnected();
      if (err) return err;
      const accounts = state.financeAccounts ?? [];
      if (accounts.length === 0) {
        return buildNotConnectedToolResult("finances");
      }
      return {
        status: "ok" as const,
        accounts,
        feeds: [
          {
            id: "feed-chase",
            institutionName: "Chase",
            status: "healthy",
            accountCount: 1,
          },
          {
            id: "feed-mercury",
            institutionName: "Mercury",
            status: "healthy",
            accountCount: 1,
          },
          {
            id: "feed-sofi",
            institutionName: "SoFi",
            status: "healthy",
            accountCount: 1,
          },
        ],
      };
    },

    get_spend_summary: async () => {
      const err =
        checkInjectedError("get_spend_summary") ?? financesDisconnected();
      if (err) return err;
      if (!state.financeSpendSummary || (state.financeAccounts ?? []).length === 0) {
        return buildNotConnectedToolResult("finances");
      }
      return { status: "ok" as const, ...state.financeSpendSummary };
    },

    search_finance_transactions: async (input) => {
      const err =
        checkInjectedError("search_finance_transactions") ??
        financesDisconnected();
      if (err) return err;
      if ((state.financeAccounts ?? []).length === 0) {
        return buildNotConnectedToolResult("finances");
      }
      const q = String(input.q ?? "").trim().toLowerCase();
      const inboxOnly = Boolean(input.inboxOnly);
      const accountId =
        typeof input.accountId === "string" && input.accountId.trim()
          ? input.accountId.trim()
          : null;
      const items = (state.financeTransactions ?? []).filter((tx) => {
        if (inboxOnly && tx.status !== "inbox") return false;
        if (accountId && tx.accountId !== accountId) return false;
        if (q) {
          const hay = `${tx.memo} ${tx.merchant} ${tx.category?.name ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return {
        status: "ok" as const,
        items,
        nextCursor: null,
        hasMore: false,
      };
    },

    create_issue: async (input) => {
      const err = checkInjectedError("create_issue");
      if (err) return err;
      const created: QuickFixtureIssue = {
        id: `iss-${mutableIssues.length + 10}`,
        title: String(input.title ?? "").trim(),
        description:
          typeof input.description === "string" ? input.description : null,
        area:
          typeof input.areaName === "string" && input.areaName.trim()
            ? input.areaName.trim()
            : "General",
        state: "active",
        dueDate: typeof input.dueDate === "string" ? input.dueDate : null,
        reviewDate:
          typeof input.reviewDate === "string" ? input.reviewDate : null,
        overdue: false,
      };
      mutableIssues.push(created);
      return { status: "ok" as const, issue: created };
    },

    resolve_issue: async (input) => {
      const err = checkInjectedError("resolve_issue");
      if (err) return err;
      const id = String(input.issueId ?? "").trim();
      const idx = mutableIssues.findIndex((row) => row.id === id);
      if (idx === -1) {
        return {
          status: "error" as const,
          error: "No open task with that id. List tasks first.",
        };
      }
      const match = mutableIssues[idx]!;
      mutableIssues[idx] = { ...match, state: "resolved" };
      return { status: "ok" as const, resolved: match.title, area: match.area };
    },

    create_goal: async (input) => {
      const err = checkInjectedError("create_goal");
      if (err) return err;
      const created: QuickFixtureGoal = {
        id: `goal-${mutableGoals.length + 10}`,
        title: String(input.title ?? "").trim(),
        status: "active",
        targetDate:
          typeof input.targetDate === "string" ? input.targetDate : null,
        notes: typeof input.notes === "string" ? input.notes : null,
        projectId:
          typeof input.projectId === "string" ? input.projectId : null,
        projectName:
          typeof input.projectName === "string" ? input.projectName : null,
      };
      mutableGoals.push(created);
      return { status: "ok" as const, goal: created };
    },

    update_goal: async (input) => {
      const err = checkInjectedError("update_goal");
      if (err) return err;
      const id = String(input.goalId ?? "").trim();
      const idx = mutableGoals.findIndex((g) => g.id === id);
      if (idx === -1) {
        return { status: "error" as const, error: "No goal with that id." };
      }
      const current = mutableGoals[idx]!;
      const updated: QuickFixtureGoal = {
        ...current,
        ...(typeof input.title === "string" && input.title.trim()
          ? { title: input.title.trim() }
          : {}),
        ...(input.status === "active" || input.status === "done"
          ? { status: input.status }
          : {}),
        ...(typeof input.targetDate === "string"
          ? { targetDate: input.targetDate }
          : {}),
        ...(typeof input.notes === "string" ? { notes: input.notes } : {}),
      };
      mutableGoals[idx] = updated;
      return { status: "ok" as const, goal: updated };
    },

    write_wiki_page: async (input) => {
      const err = checkInjectedError("write_wiki_page");
      if (err) return err;
      const title =
        typeof input.title === "string" && input.title.trim()
          ? input.title.trim()
          : "Untitled";
      const markdown = String(input.markdown ?? "");
      const existingId =
        typeof input.pageId === "string" ? input.pageId.trim() : "";
      if (existingId) {
        const idx = mutableWikiPages.findIndex((p) => p.id === existingId);
        if (idx === -1) {
          return { status: "error" as const, error: "Wiki page not found." };
        }
        const updated: QuickFixtureWikiPage = {
          ...mutableWikiPages[idx]!,
          title,
          markdown,
        };
        mutableWikiPages[idx] = updated;
        return {
          status: "ok" as const,
          id: updated.id,
          title: updated.title,
          version: 2,
          created: false,
        };
      }
      const created: QuickFixtureWikiPage = {
        id: `wiki-${mutableWikiPages.length + 10}`,
        title,
        parentId:
          typeof input.parentId === "string" ? input.parentId.trim() : null,
        markdown,
      };
      mutableWikiPages.push(created);
      return {
        status: "ok" as const,
        id: created.id,
        title: created.title,
        version: 1,
        created: true,
      };
    },

    create_calendar_event: async (input) => {
      const err =
        checkInjectedError("create_calendar_event") ?? calendarDisconnected();
      if (err) return err;
      const created: QuickFixtureCalendarEvent = {
        id: `evt-${mutableCalendarEvents.length + 10}`,
        calendarId:
          typeof input.calendarId === "string" ? input.calendarId : "primary",
        summary: String(input.summary ?? "").trim(),
        start: String(input.start ?? ""),
        end: String(input.end ?? ""),
        location:
          typeof input.location === "string" ? input.location : undefined,
        description:
          typeof input.description === "string" ? input.description : undefined,
      };
      mutableCalendarEvents.push(created);
      return { status: "ok" as const, event: created };
    },

    create_apple_reminder: async (input) => {
      const err = checkInjectedError("create_apple_reminder");
      if (err) return err;
      if (state.appleRemindersEnabled === false) {
        return buildNotConnectedToolResult("apple_reminders");
      }
      const created = {
        id: `rem-${mutableAppleReminders.length + 10}`,
        title: String(input.title ?? "").trim(),
        listTitle:
          typeof input.listTitle === "string" && input.listTitle.trim()
            ? input.listTitle.trim()
            : "Reminders",
        completed: false,
        dueDate: typeof input.dueAt === "string" ? input.dueAt : null,
      };
      mutableAppleReminders.push(created);
      return {
        status: "queued" as const,
        actionId: `act-${mutableAppleReminders.length}`,
        title: created.title,
        message: "Queued for your iPhone Apple Reminders.",
      };
    },

    complete_apple_reminder: async (input) => {
      const err = checkInjectedError("complete_apple_reminder");
      if (err) return err;
      if (state.appleRemindersEnabled === false) {
        return buildNotConnectedToolResult("apple_reminders");
      }
      const id = String(input.reminderId ?? "").trim();
      const idx = mutableAppleReminders.findIndex((r) => r.id === id);
      if (idx !== -1) {
        mutableAppleReminders[idx] = {
          ...mutableAppleReminders[idx]!,
          completed: input.completed !== false,
        };
      }
      return {
        status: "queued" as const,
        actionId: `act-complete-${id}`,
        reminderId: id,
        completed: input.completed !== false,
      };
    },

    create_apple_calendar_event: async (input) => {
      const err = checkInjectedError("create_apple_calendar_event");
      if (err) return err;
      if (state.appleCalendarEnabled === false) {
        return buildNotConnectedToolResult("apple_calendar");
      }
      const created = {
        id: `aevt-${mutableAppleCalendarEvents.length + 10}`,
        title: String(input.title ?? "").trim(),
        calendarTitle: "Calendar",
        start: String(input.startAt ?? ""),
        end: String(input.endAt ?? ""),
        location:
          typeof input.location === "string" ? input.location : undefined,
      };
      mutableAppleCalendarEvents.push(created);
      return {
        status: "queued" as const,
        actionId: `act-cal-${mutableAppleCalendarEvents.length}`,
        title: created.title,
      };
    },

    generate_image: async (input) => {
      const err = checkInjectedError("generate_image");
      if (err) return err;
      const prompt = String(input.prompt ?? "").trim();
      return {
        status: "ok" as const,
        url: "https://blob.pearl.example/quick-images/generated-sample.png",
        downloadUrl:
          "https://blob.pearl.example/quick-images/generated-sample.png?download=1",
        pathname: "quick-images/eval-fixture-user/generated-sample.png",
        model: "spacexai/grok-imagine-image-2.0",
        prompt,
      };
    },
  };

  // Deprecated aliases retained for durable quick-chat eval sessions.
  handlers.list_responsibilities = handlers.list_routines!;
  handlers.read_responsibility = handlers.read_routine!;

  const tools: ToolSet = {};
  for (const [name, prodTool] of Object.entries(prodTools)) {
    const handler = handlers[name];
    if (!handler) {
      throw new Error(
        `Missing fixture handler for production quick-chat tool "${name}". Update evals/quick-chat/fixtures/tools.ts.`,
      );
    }
    if ((prodTool as { type?: string }).type === "provider") {
      tools[name] = tool({
        description:
          "Search the public web via Parallel Search for current information.",
        inputSchema: (prodTool as { inputSchema: unknown }).inputSchema as never,
        execute: async (args: unknown) =>
          handler((args ?? {}) as Record<string, unknown>),
      });
    } else {
      tools[name] = {
        ...prodTool,
        execute: async (args: unknown) =>
          handler((args ?? {}) as Record<string, unknown>),
      } as Tool<unknown, unknown>;
    }
  }

  return {
    tools,
    state,
    patchState,
    createdDrafts,
    startedSessions,
    memories,
    toolNames: Object.keys(tools),
  };
}
