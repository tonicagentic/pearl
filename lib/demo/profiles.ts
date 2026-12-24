/**
 * Coherent demo user profiles for Pearl testing, evals, local seeding, and
 * App Store / marketing screenshots.
 *
 * Each profile models a distinct, internally consistent person so that
 * threads, coder delegations, background jobs, goals, projects, finances,
 * wiki pages, and connected tools all tell one believable story.
 */

export {
  DEMO_ACCOUNT_FIXTURES,
  DEMO_ACCOUNT_IDS,
  DEMO_ACCOUNT_LIST,
  DEMO_ANCHOR_DATE,
  demoAccountByEmail,
  isDemoAccountId,
  type DemoAccountFixture,
  type DemoAccountId,
} from "./account-fixtures";

export type DemoProfileId = "elena" | "devon" | "marcus" | "hannah" | "samira";

export interface DemoProjectSpec {
  readonly id: string;
  readonly name: string;
  readonly iconKey: string;
  readonly color: "slate" | "blue" | "emerald" | "amber" | "violet" | "rose";
  readonly status: "active" | "paused";
  readonly priority: "high" | "medium" | "low";
  readonly targetDate: string | null;
  readonly instructions: string;
  readonly openIssueCount: number;
}

export interface DemoGoalSpec {
  readonly id: string;
  readonly title: string;
  readonly status: "active" | "done";
  readonly targetDate: string | null;
  readonly pacingLabel: "Ahead" | "On track" | "At risk" | null;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly notes: string;
}

export interface DemoCoderJobSpec {
  readonly title: string;
  readonly userPrompt: string;
  readonly repoOwner: string;
  readonly repoName: string;
  readonly defaultBranch: string;
  readonly branch: string;
  readonly elapsedLabel: string;
  readonly taskLabel: string;
  readonly prNumber: number;
  readonly prTitle: string;
  readonly prDraft: boolean;
  readonly previewOrigin?: string;
  readonly summary: string;
  readonly assistantReply: string;
  readonly files: readonly {
    readonly path: string;
    readonly additions: number;
    readonly deletions: number;
  }[];
}

export interface DemoMorningBriefSpec {
  readonly userPrompt: string;
  readonly sourcesLabel: string;
  readonly headline: string;
  readonly items: readonly {
    readonly badge: string;
    readonly title: string;
    readonly detail: string;
  }[];
  readonly closingLine: string;
}

export interface DemoInboxApprovalSpec {
  readonly userPrompt: string;
  readonly summaryLine: string;
  readonly draftTo: string;
  readonly draftSubject: string;
  readonly draftBody: string;
  readonly approvalTitle: string;
  readonly approvalDetail: string;
  readonly allowLabel: string;
  readonly denyLabel: string;
}

export interface DemoThinkingDecisionSpec {
  readonly userPrompt: string;
  readonly framingLead: string;
  readonly tradeoffs: readonly {
    readonly label: string;
    readonly detail: string;
  }[];
  readonly recommendation: string;
  readonly clarifyingQuestion: string;
}

export interface DemoContractAnalysisSpec {
  readonly attachmentName: string;
  readonly attachmentMeta: string;
  readonly userPrompt: string;
  readonly clauses: readonly {
    readonly section: string;
    readonly severity: "high" | "medium";
    readonly title: string;
    readonly explanation: string;
  }[];
  readonly redlineSnippet: string;
}

export interface DemoProspectingListSpec {
  readonly userPrompt: string;
  readonly taskLabel: string;
  readonly elapsedLabel: string;
  readonly artifactFileName: string;
  readonly totalVerified: number;
  readonly prospects: readonly {
    readonly brand: string;
    readonly contact: string;
    readonly email: string;
    readonly angle: string;
  }[];
}

export interface DemoResearchArtifactSpec {
  readonly userPrompt: string;
  readonly sourcesStep: string;
  readonly savedStep: string;
  readonly tableTitle: string;
  readonly rows: readonly {
    readonly name: string;
    readonly area: string;
    readonly rate: string;
    readonly note: string;
  }[];
  readonly artifactFileName: string;
  readonly artifactProjectName: string;
}

export interface DemoBackgroundJobSpec {
  readonly id: string;
  readonly title: string;
  readonly timestamp: string;
  readonly preview: string;
  readonly projectName: string;
  readonly statusDot: "running" | "attention" | "scheduled" | "done";
  readonly scheduleSummary?: string;
}

export interface DemoWikiPageSpec {
  readonly id: string;
  readonly title: string;
  readonly parentId: string | null;
  readonly markdown: string;
}

export interface DemoFinanceSpec {
  readonly connected: boolean;
  readonly syncedAgoLabel: string;
  readonly billsTotalLabel: string;
  readonly billsPaidLabel: string;
  readonly spendingMonthLabel: string;
  readonly spendingPaceLabel: string;
  readonly netWorthLabel: string;
  readonly accountCountLabel: string;
  readonly topBills: readonly {
    readonly initial: string;
    readonly name: string;
    readonly amountLabel: string;
  }[];
  readonly topCategories: readonly {
    readonly name: string;
    readonly amountLabel: string;
  }[];
  readonly recentTransactions: readonly {
    readonly id: string;
    readonly merchant: string;
    readonly meta: string;
    readonly amount: number;
    readonly amountLabel: string;
    readonly type: "expense" | "income";
  }[];
}

export interface DemoConnectionSpec {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
  readonly accountLabel?: string;
  readonly description: string;
}

export interface DemoProfile {
  readonly id: DemoProfileId;
  readonly roleSummary: string;
  readonly bestFor: readonly string[];
  readonly user: {
    readonly firstName: string;
    readonly fullName: string;
    readonly email: string;
    readonly githubHandle: string | null;
    readonly homeCity: string;
    readonly timezone: string;
    readonly primaryResidence: string;
    readonly planPreferences: string;
    readonly healthNotes?: string;
    readonly memories: readonly string[];
  };
  readonly projects: readonly DemoProjectSpec[];
  readonly goals: readonly DemoGoalSpec[];
  readonly coderJob: DemoCoderJobSpec | null;
  readonly morningBrief?: DemoMorningBriefSpec;
  readonly thinkingDecision?: DemoThinkingDecisionSpec;
  readonly contractAnalysis?: DemoContractAnalysisSpec;
  readonly prospectingList?: DemoProspectingListSpec;
  readonly inboxApproval?: DemoInboxApprovalSpec;
  readonly researchArtifact?: DemoResearchArtifactSpec;
  readonly backgroundJobs: readonly DemoBackgroundJobSpec[];
  readonly wikiPages: readonly DemoWikiPageSpec[];
  readonly finances: DemoFinanceSpec;
  readonly connections: readonly DemoConnectionSpec[];
}

export const ELENA_PROFILE: DemoProfile = {
  id: "elena",
  roleSummary: "Creator, design newsletter writer & solo founder of Fieldnote",
  bestFor: [
    "App Store & marketing screenshots (all 8 creator + solo-founder flows)",
    "Full-stack QA across thinking partner, PDF analysis, prospecting, mail approval, finances, and coder",
    "Coherent independent-worker story (newsletter/sponsorships + studio finances + indie product)",
  ],
  user: {
    firstName: "Elena",
    fullName: "Elena Vasquez",
    email: "elena@fieldnote.app",
    githubHandle: "@elenavasquez",
    homeCity: "Portland, OR",
    timezone: "America/Los_Angeles",
    primaryResidence: "Portland, OR",
    planPreferences:
      "Concise answers, cite sources, prefer draft PRs on feature branches rather than pushing to main.",
    healthNotes: "Training for a spring half marathon; runs Tue/Thu/Sat mornings.",
    memories: [
      "Solo founder of Fieldnote (minimalist journaling & weather-log app at fieldnote-app/fieldnote).",
      "Lives in Portland, OR (America/Los_Angeles). Prefers concise, direct summaries.",
      "Always open draft or reviewable PRs against main; never merge without approval.",
      "Planning a 10-day spring trip to Kyoto & Naoshima in April.",
    ],
  },
  projects: [
    {
      id: "proj-fieldnote-18",
      name: "Fieldnote v1.8",
      iconKey: "code-2",
      color: "blue",
      status: "active",
      priority: "high",
      targetDate: "2026-12-28",
      instructions:
        "Repo: fieldnote-app/fieldnote (Expo iOS + Next.js sync API). Keep offline SQLite queue idempotent and test all sync edge cases.",
      openIssueCount: 5,
    },
    {
      id: "proj-studio-taxes",
      name: "Studio Taxes 2026",
      iconKey: "receipt",
      color: "emerald",
      status: "active",
      priority: "medium",
      targetDate: "2027-01-15",
      instructions:
        "Track quarterly federal & Oregon estimated payments, SaaS write-offs, and Stripe payouts for Fieldnote LLC.",
      openIssueCount: 2,
    },
    {
      id: "proj-kyoto-trip",
      name: "Kyoto Spring Trip",
      iconKey: "compass",
      color: "amber",
      status: "active",
      priority: "low",
      targetDate: "2027-04-10",
      instructions:
        "10-day April itinerary across Kyoto, Uji, and Naoshima. Prefer quiet design ryokans and morning temple visits.",
      openIssueCount: 3,
    },
    {
      id: "proj-essays",
      name: "Field Notes Essays",
      iconKey: "pen-tool",
      color: "violet",
      status: "active",
      priority: "low",
      targetDate: null,
      instructions:
        "Monthly calm-software essays on indie building, offline-first sync, and design craft.",
      openIssueCount: 1,
    },
  ],
  goals: [
    {
      id: "goal-v18-sync",
      title: "Ship Fieldnote v1.8 offline sync",
      status: "active",
      targetDate: "2026-12-28",
      pacingLabel: "On track",
      projectId: "proj-fieldnote-18",
      projectName: "Fieldnote v1.8",
      notes: "Finish duplicate draft fix (#142) and run 48h TestFlight soak.",
    },
    {
      id: "goal-1k-subs",
      title: "Reach 1,000 paid subscribers",
      status: "active",
      targetDate: "2027-01-31",
      pacingLabel: "Ahead",
      projectId: "proj-fieldnote-18",
      projectName: "Fieldnote v1.8",
      notes: "Currently at 842 active annual/monthly subscribers (+64 this month).",
    },
    {
      id: "goal-q4-tax",
      title: "Finalize Q4 estimated tax filing",
      status: "active",
      targetDate: "2027-01-15",
      pacingLabel: "On track",
      projectId: "proj-studio-taxes",
      projectName: "Studio Taxes 2026",
      notes: "Categorize remaining December hosting & travel receipts before Jan 10.",
    },
    {
      id: "goal-sqlite-queue",
      title: "Migrate sync queue to local SQLite",
      status: "done",
      targetDate: "2026-12-08",
      pacingLabel: null,
      projectId: "proj-fieldnote-18",
      projectName: "Fieldnote v1.8",
      notes: "Cut cold-start sync latency by 62% on iPhone.",
    },
    {
      id: "goal-osaka-flights",
      title: "Book nonstop flights to Osaka",
      status: "done",
      targetDate: "2026-12-10",
      pacingLabel: null,
      projectId: "proj-kyoto-trip",
      projectName: "Kyoto Spring Trip",
      notes: "Booked outbound Apr 10, return Apr 20 via PDX -> SEA -> KIX.",
    },
  ],
  coderJob: {
    title: "Fix offline sync race",
    userPrompt:
      "Fix the duplicate draft bug when reconnecting from airplane mode in fieldnote-app/fieldnote and open a PR.",
    repoOwner: "fieldnote-app",
    repoName: "fieldnote",
    defaultBranch: "main",
    branch: "fix/offline-draft-dedupe",
    elapsedLabel: "1m 42s",
    taskLabel: "Fix duplicate offline drafts",
    prNumber: 142,
    prTitle: "Deduplicate offline drafts by clientId",
    prDraft: false,
    previewOrigin: "fieldnote-pr-142.vercel.app",
    summary:
      "Keyed queued uploads by stable clientId and merged reconnect retries atomically. All 14 offline sync tests pass.",
    assistantReply:
      "Added idempotent `clientId` deduplication in `draft-queue.ts` and verified 14 sync tests pass. PR #142 is ready for your review.",
    files: [
      { path: "src/sync/draft-queue.ts", additions: 48, deletions: 12 },
      { path: "src/sync/merge.ts", additions: 14, deletions: 9 },
      { path: "__tests__/offline-sync.test.ts", additions: 32, deletions: 0 },
    ],
  },
  morningBrief: {
    userPrompt:
      "What needs my attention today before the newsletter & v1.8 drop?",
    sourcesLabel: "Checked Gmail, Calendar, and Projects · 3 sources",
    headline: "Three things to wrap up today:",
    items: [
      {
        badge: "Contract",
        title: "Kanso Q1 sponsor agreement redlines",
        detail: "Flagged perpetual ad usage & Net-60 terms; reply due at 5 PM.",
      },
      {
        badge: "Calendar",
        title: "2:00 PM · TestFlight v1.8 soak check-in",
        detail: "Open morning until 2 PM — best block for newsletter draft.",
      },
      {
        badge: "GitHub",
        title: "PR #142 offline draft dedupe ready",
        detail: "14 sync tests passing and Vercel preview is live.",
      },
    ],
    closingLine:
      "Want me to send the Kanso redline reply or review PR #142 first?",
  },
  thinkingDecision: {
    userPrompt:
      "A brand offered $12k for 2 newsletter issues + 12-month paid ad usage rights. Should I counter or pass?",
    framingLead:
      "The base fee fits your rate card, but 12-month paid ad rights is usually priced separately at 1.5–2× the placement fee.",
    tradeoffs: [
      {
        label: "Usage rights",
        detail:
          "12 months of paid whitelisting puts your name in ad feeds long after the issue ships.",
      },
      {
        label: "Exclusivity cost",
        detail:
          "Locks out two higher-fit Q1 design tools already on your prospect list.",
      },
      {
        label: "Runway upside",
        detail:
          "Covers 2 months of studio overhead if scoped cleanly to 90-day usage.",
      },
    ],
    recommendation:
      "Counter at $18k for 90-day usage rights (or keep $12k with organic newsletter placement only).",
    clarifyingQuestion:
      "Do you want the cash locked in for Q1 runway, or would you rather keep the February slot open for a better fit?",
  },
  contractAnalysis: {
    attachmentName: "Kanso_Sponsor_Agreement_Q1.pdf",
    attachmentMeta: "PDF · 4 pages · 184 KB",
    userPrompt:
      "Flag anything risky in this sponsorship contract and draft redlines.",
    clauses: [
      {
        section: "§4.2",
        severity: "high",
        title: "Perpetual paid ad usage rights",
        explanation:
          "Grants worldwide paid-media rights forever with no renewal fee. Cap at 90 days.",
      },
      {
        section: "§6.1",
        severity: "medium",
        title: "Net-60 payment after publish",
        explanation:
          "Your standard terms are 50% upfront, balance Net-15 on publish.",
      },
      {
        section: "§8.3",
        severity: "medium",
        title: "Broad productivity-tool exclusivity",
        explanation:
          "Blocks all software sponsors for 6 months. Narrow to direct note-taking competitors for 30 days.",
      },
    ],
    redlineSnippet:
      "“Usage rights are limited to organic channels and 90 days of paid promotion from publish date. Payment is 50% on signature, 50% Net-15.”",
  },
  prospectingList: {
    userPrompt:
      "Find 18 design-forward brands sponsoring independent newsletters, verify marketing leads, and save a shortlist.",
    taskLabel: "Sponsor prospect shortlist",
    elapsedLabel: "1m 14s",
    artifactFileName: "Q1_Sponsor_Prospects.csv",
    totalVerified: 18,
    prospects: [
      {
        brand: "Linear",
        contact: "Claire Sato · Brand Lead",
        email: "claire@linear.example",
        angle: "Craft & calm software readership fit",
      },
      {
        brand: "Raycast",
        contact: "Henrik Lind · Partnerships",
        email: "henrik@raycast.example",
        angle: "Mac power-user & indie maker overlap",
      },
      {
        brand: "Readwise",
        contact: "Nadia Park · Growth",
        email: "nadia@readwise.example",
        angle: "Active Q1 newsletter sponsor",
      },
      {
        brand: "Framer",
        contact: "Tomás Vega · Creator Mktg",
        email: "tomas@framer.example",
        angle: "Sponsoring solo studio spotlights",
      },
    ],
  },
  inboxApproval: {
    userPrompt:
      "Triage my unread Gmail, archive newsletters, and draft replies for anything urgent.",
    summaryLine:
      "Reviewed 14 unread threads in elena@fieldnote.app. Drafted a reply to Sara and queued 9 promotional threads to archive.",
    draftTo: "sara@calmtools.co",
    draftSubject: "Re: Fieldnote v1.8 feature screenshots",
    draftBody:
      "Hi Sara — thanks for featuring Fieldnote! Attached are two fresh v1.8 shots showing offline sync and our new daily log.",
    approvalTitle: "Save 1 Gmail draft & archive 9 newsletters",
    approvalDetail:
      "Paused until you confirm. Nothing is sent or archived without approval.",
    allowLabel: "Allow",
    denyLabel: "Deny",
  },
  researchArtifact: {
    userPrompt:
      "Compare quiet design ryokans in Kyoto for Apr 11–14 under ¥45,000/night and save a brief to Kyoto Spring Trip.",
    sourcesStep: "Searched 14 sources · verified April availability",
    savedStep: "Saved Kyoto Ryokan Shortlist.md to Kyoto Spring Trip",
    tableTitle: "Top 3 quiet design ryokans (Apr 11–14)",
    rows: [
      {
        name: "Nazuna Tsubaki",
        area: "Shimogyo",
        rate: "¥38,400",
        note: "Private garden alley, quiet machiya suites",
      },
      {
        name: "Maana Kiyomizu",
        area: "Higashiyama",
        rate: "¥41,800",
        note: "Wabi-sabi plaster interiors, soaking tub",
      },
      {
        name: "Kagetsu Annex",
        area: "Okazaki",
        rate: "¥34,900",
        note: "Walk to Nanzen-ji at 6 AM, cedar bath",
      },
    ],
    artifactFileName: "Kyoto Ryokan Shortlist.md",
    artifactProjectName: "Kyoto Spring Trip · 3 sources cited",
  },
  backgroundJobs: [
    {
      id: "job-offline-sync",
      title: "Fix offline sync race · PR #142",
      timestamp: "2m",
      preview:
        "Delegated to coder on fieldnote-app/fieldnote. 14 tests passing and PR ready to review.",
      projectName: "Fieldnote v1.8",
      statusDot: "running",
    },
    {
      id: "job-review-digest",
      title: "Weekly App Store review digest",
      timestamp: "18m",
      preview:
        "4.9★ avg across 19 new reviews. 3 users asked for Apple Watch quick-capture.",
      projectName: "Fieldnote v1.8",
      statusDot: "attention",
      scheduleSummary: "Mondays at 8:00 AM PT",
    },
    {
      id: "job-expense-sync",
      title: "December studio expense categorization",
      timestamp: "8:00 AM",
      preview:
        "Matched 16 Plaid transactions and tagged 2 recurring SaaS invoices for Q4 taxes.",
      projectName: "Studio Taxes 2026",
      statusDot: "scheduled",
      scheduleSummary: "Daily at 8:00 AM PT",
    },
    {
      id: "job-v18-changelog",
      title: "Draft Fieldnote v1.8 release notes",
      timestamp: "Yesterday",
      preview:
        "Compiled 9 merged PRs into App Store What's New copy and TestFlight notes.",
      projectName: "Fieldnote v1.8",
      statusDot: "done",
    },
    {
      id: "job-kyoto-ryokans",
      title: "Kyoto spring ryokan availability watch",
      timestamp: "Dec 10",
      preview:
        "Found 2 garden-view rooms in Higashiyama for April 11–14 under ¥42,000/night.",
      projectName: "Kyoto Spring Trip",
      statusDot: "done",
    },
  ],
  wikiPages: [
    {
      id: "wiki-fn-arch",
      title: "Fieldnote Offline Sync Spec",
      parentId: null,
      markdown:
        "# Offline Sync Architecture\n\n- Local SQLite queue stores mutations keyed by `clientId`.\n- Reconnect flushes idempotently via `POST /api/v1/sync/batch`.\n- Conflict resolution prefers last-write-wins per paragraph block.",
    },
    {
      id: "wiki-v18-checklist",
      title: "v1.8 Release Checklist",
      parentId: null,
      markdown:
        "# Fieldnote v1.8 Launch\n\n- [x] SQLite queue migration\n- [ ] Merge PR #142 offline draft dedupe\n- [ ] Run 48h TestFlight soak\n- [ ] Publish App Store screenshots",
    },
    {
      id: "wiki-kyoto-itinerary",
      title: "Kyoto & Naoshima Notes",
      parentId: null,
      markdown:
        "# Kyoto Spring Trip\n\n- Stay: Higashiyama (3 nights), Naoshima (2 nights), Uji day trip.\n- Morning coffee: Weekenders Coffee Tominokoji.",
    },
  ],
  finances: {
    connected: true,
    syncedAgoLabel: "Synced 4m ago",
    billsTotalLabel: "$2,120",
    billsPaidLabel: "$1,870",
    spendingMonthLabel: "$2,640",
    spendingPaceLabel: "Day 13 · 42%",
    netWorthLabel: "$64,400",
    accountCountLabel: "4 accounts",
    topBills: [
      { initial: "S", name: "Studio Rent", amountLabel: "$1,850" },
      { initial: "V", name: "Vercel Pro", amountLabel: "$20" },
    ],
    topCategories: [
      { name: "Groceries", amountLabel: "$620" },
      { name: "Studio & Hosting", amountLabel: "$480" },
    ],
    recentTransactions: [
      {
        id: "tx-elena-1",
        merchant: "Whole Foods Market",
        meta: "Dec 13 · Groceries · Chase Sapphire",
        amount: -86.4,
        amountLabel: "-$86.40",
        type: "expense",
      },
      {
        id: "tx-elena-2",
        merchant: "Stripe Payout",
        meta: "Dec 12 · Fieldnote MRR · Mercury",
        amount: 4820,
        amountLabel: "+$4,820",
        type: "income",
      },
      {
        id: "tx-elena-3",
        merchant: "Blue Bottle Coffee",
        meta: "Dec 12 · Dining · Chase Sapphire",
        amount: -6.5,
        amountLabel: "-$6.50",
        type: "expense",
      },
    ],
  },
  connections: [
    {
      id: "gmail",
      name: "Gmail",
      connected: true,
      accountLabel: "elena@fieldnote.app",
      description: "Read, triage, and draft email threads",
    },
    {
      id: "github",
      name: "GitHub",
      connected: true,
      accountLabel: "@elenavasquez",
      description: "Repos, issues, branches, and pull requests",
    },
    {
      id: "google-calendar",
      name: "Google Calendar",
      connected: false,
      description: "Read events and schedule meetings",
    },
    {
      id: "vercel",
      name: "Vercel",
      connected: false,
      description: "Monitor deployments and runtime logs",
    },
    {
      id: "linear",
      name: "Linear",
      connected: false,
      description: "Sync issues, cycles and project updates",
    },
    {
      id: "apple-calendar",
      name: "Apple Calendar",
      connected: false,
      description: "Sync iCloud events on this iPhone",
    },
  ],
};

export const MARCUS_PROFILE: DemoProfile = {
  id: "marcus",
  roleSummary: "Staff platform engineer & tech lead at Lattice Systems",
  bestFor: [
    "Multi-repo coder delegation, PR reviews, and CI failure debugging",
    "Vercel preview/prod deployments, Sentry triage, and Linear issue sync",
    "Technical RFCs and architecture wiki workflows",
  ],
  user: {
    firstName: "Marcus",
    fullName: "Marcus Okafor",
    email: "marcus@lattice-eng.example",
    githubHandle: "@mokafor",
    homeCity: "Brooklyn, NY",
    timezone: "America/New_York",
    primaryResidence: "Brooklyn, NY",
    planPreferences:
      "Lead with root cause, link exact file paths and commit SHAs, always run unit + integration tests before opening PRs.",
    memories: [
      "Staff Platform Engineer owning lattice-core/api-gateway and lattice-core/billing-worker.",
      "Lives in Brooklyn, NY (America/New_York). On-call rotation ends Monday 9 AM ET.",
      "Never auto-merge production PRs; require CI green and review sign-off.",
    ],
  },
  projects: [
    {
      id: "proj-rate-limiter",
      name: "Gateway Rate Limiter v2",
      iconKey: "server",
      color: "slate",
      status: "active",
      priority: "high",
      targetDate: "2026-12-22",
      instructions:
        "Repo: lattice-core/api-gateway. Sliding-window Redis token bucket with zero p99 regression.",
      openIssueCount: 7,
    },
    {
      id: "proj-q1-reliability",
      name: "Q1 Reliability Roadmap",
      iconKey: "shield-check",
      color: "blue",
      status: "active",
      priority: "medium",
      targetDate: "2027-01-20",
      instructions:
        "SLOs, canary rollouts, and automated Sentry regression alerts across core services.",
      openIssueCount: 4,
    },
  ],
  goals: [
    {
      id: "goal-p99-latency",
      title: "Cut gateway p99 latency under 45ms",
      status: "active",
      targetDate: "2026-12-22",
      pacingLabel: "On track",
      projectId: "proj-rate-limiter",
      projectName: "Gateway Rate Limiter v2",
      notes: "Down from 78ms to 51ms after connection pool tuning.",
    },
    {
      id: "goal-zero-flaky-ci",
      title: "Eliminate flaky CI retries on api-gateway",
      status: "active",
      targetDate: "2027-01-12",
      pacingLabel: "At risk",
      projectId: "proj-q1-reliability",
      projectName: "Q1 Reliability Roadmap",
      notes: "2 Redis test container timing flakes left.",
    },
  ],
  coderJob: {
    title: "Fix burst-limit race in gateway",
    userPrompt:
      "Investigate the failing CI check on lattice-core/api-gateway PR #418, fix the Redis Lua script burst-limit race, and push to the branch.",
    repoOwner: "lattice-core",
    repoName: "api-gateway",
    defaultBranch: "main",
    branch: "fix/token-bucket-atomic-ttl",
    elapsedLabel: "2m 18s",
    taskLabel: "Fix token bucket TTL race",
    prNumber: 418,
    prTitle: "Make sliding-window bucket refill atomic",
    prDraft: false,
    summary:
      "Replaced two-step EXPIRE with atomic PEXPIRE inside the Lua script; all 42 gateway concurrency tests pass.",
    assistantReply:
      "Fixed the non-atomic TTL race in `rate-limit.lua` and pushed to `fix/token-bucket-atomic-ttl`. All 42 concurrency tests are green on PR #418.",
    files: [
      { path: "src/middleware/rate-limit.lua", additions: 19, deletions: 11 },
      { path: "src/middleware/limiter.ts", additions: 27, deletions: 8 },
      { path: "tests/limiter-concurrency.test.ts", additions: 64, deletions: 0 },
    ],
  },
  backgroundJobs: [
    {
      id: "job-pr-418",
      title: "Fix burst-limit race · PR #418",
      timestamp: "5m",
      preview:
        "Coder fixed atomic Lua refill in lattice-core/api-gateway; CI checks green.",
      projectName: "Gateway Rate Limiter v2",
      statusDot: "running",
    },
    {
      id: "job-oncall-brief",
      title: "Daily on-call & Sentry digest",
      timestamp: "8:30 AM",
      preview:
        "0 Sev-1 incidents overnight; 1 elevated 502 spike on EU-West webhook worker.",
      projectName: "Q1 Reliability Roadmap",
      statusDot: "scheduled",
      scheduleSummary: "Weekdays at 8:30 AM ET",
    },
  ],
  wikiPages: [
    {
      id: "wiki-rfc-019",
      title: "RFC-019: Atomic Token Bucket",
      parentId: null,
      markdown:
        "# RFC-019: Atomic Token Bucket\n\nMove refill + TTL update into one Redis Lua script to eliminate multi-region burst overshoot.",
    },
  ],
  finances: {
    connected: true,
    syncedAgoLabel: "Synced 12m ago",
    billsTotalLabel: "$3,850",
    billsPaidLabel: "$3,850",
    spendingMonthLabel: "$4,120",
    spendingPaceLabel: "Day 13 · 44%",
    netWorthLabel: "$182,500",
    accountCountLabel: "5 accounts",
    topBills: [
      { initial: "B", name: "Brooklyn Apt", amountLabel: "$3,600" },
      { initial: "C", name: "ConEdison", amountLabel: "$145" },
    ],
    topCategories: [
      { name: "Dining", amountLabel: "$640" },
      { name: "Groceries", amountLabel: "$510" },
    ],
    recentTransactions: [
      {
        id: "tx-marcus-1",
        merchant: "Trader Joe's",
        meta: "Dec 13 · Groceries · Amex Gold",
        amount: -112.8,
        amountLabel: "-$112.80",
        type: "expense",
      },
      {
        id: "tx-marcus-2",
        merchant: "Lattice Payroll",
        meta: "Dec 11 · Salary · Checking",
        amount: 6450,
        amountLabel: "+$6,450",
        type: "income",
      },
    ],
  },
  connections: [
    {
      id: "gmail",
      name: "Gmail",
      connected: true,
      accountLabel: "marcus@lattice-eng.example",
      description: "Read, triage, and draft email threads",
    },
    {
      id: "github",
      name: "GitHub",
      connected: true,
      accountLabel: "@mokafor",
      description: "Repos, issues, branches, and pull requests",
    },
    {
      id: "vercel",
      name: "Vercel",
      connected: true,
      accountLabel: "lattice-platform",
      description: "Monitor deployments and runtime logs",
    },
    {
      id: "linear",
      name: "Linear",
      connected: true,
      accountLabel: "Lattice Core",
      description: "Sync issues, cycles and project updates",
    },
  ],
};

export const HANNAH_PROFILE: DemoProfile = {
  id: "hannah",
  roleSummary: "Residential interior designer & marathoner (non-developer ops)",
  bestFor: [
    "Non-coder everyday Pearl testing (zero GitHub/Vercel dependencies)",
    "Multi-mailbox Gmail triage (Studio + Personal) & Apple Calendar/Reminders",
    "Plaid studio/household budgeting, travel planning, and personal goals",
  ],
  user: {
    firstName: "Hannah",
    fullName: "Hannah Park",
    email: "hannah.park@gmail.example",
    githubHandle: null,
    homeCity: "Seattle, WA",
    timezone: "America/Los_Angeles",
    primaryResidence: "Seattle, WA",
    planPreferences:
      "Warm, clear tone; organize vendor comparisons in short tables; never send client emails without showing a draft first.",
    healthNotes: "Training for Seattle Half Marathon; tracks weekly mileage.",
    memories: [
      "Runs Park Studio, a boutique residential interior design practice in Seattle.",
      "Uses two Gmail accounts: Studio (hannah@parkstudio.example) and Personal (hannah.park@gmail.example).",
      "Planning an autumn family trip to Lisbon & Comporta.",
    ],
  },
  projects: [
    {
      id: "proj-madison-remodel",
      name: "Madison Park Remodel",
      iconKey: "home",
      color: "amber",
      status: "active",
      priority: "high",
      targetDate: "2027-02-15",
      instructions:
        "Kitchen & living room millwork, white-oak flooring samples, and lighting vendor lead times.",
      openIssueCount: 4,
    },
    {
      id: "proj-lisbon-trip",
      name: "Lisbon Autumn Trip",
      iconKey: "plane",
      color: "rose",
      status: "active",
      priority: "low",
      targetDate: "2027-10-04",
      instructions: "9-day family trip to Lisbon, Sintra, and Comporta.",
      openIssueCount: 2,
    },
  ],
  goals: [
    {
      id: "goal-madison-signoff",
      title: "Finalize Madison Park lighting order",
      status: "active",
      targetDate: "2026-12-20",
      pacingLabel: "On track",
      projectId: "proj-madison-remodel",
      projectName: "Madison Park Remodel",
      notes: "Waiting on brass sconce lead-time confirmation from Rejuvenation.",
    },
    {
      id: "goal-dec-miles",
      title: "Run 50 miles in December",
      status: "active",
      targetDate: "2026-12-31",
      pacingLabel: "Ahead",
      projectId: null,
      projectName: "Health",
      notes: "28 miles logged through Dec 13.",
    },
  ],
  coderJob: null,
  backgroundJobs: [
    {
      id: "job-vendor-followup",
      title: "Weekly vendor quote & lead-time check",
      timestamp: "45m",
      preview:
        "Flagged 2 overdue millwork quotes and drafted polite follow-ups for review.",
      projectName: "Madison Park Remodel",
      statusDot: "attention",
      scheduleSummary: "Fridays at 9:00 AM PT",
    },
    {
      id: "job-studio-budget",
      title: "Monthly client deposit reconciliation",
      timestamp: "Yesterday",
      preview:
        "Matched 11 studio vendor receipts against client retainer budgets.",
      projectName: "Madison Park Remodel",
      statusDot: "done",
    },
  ],
  wikiPages: [
    {
      id: "wiki-vendor-directory",
      title: "Preferred Seattle Vendors",
      parentId: null,
      markdown:
        "# Preferred Vendors\n\n- Millwork: Cascade Custom Cabinetry (6–8 wk lead time)\n- Stone: PentalQuartz Seattle showroom",
    },
  ],
  finances: {
    connected: true,
    syncedAgoLabel: "Synced 9m ago",
    billsTotalLabel: "$2,940",
    billsPaidLabel: "$2,490",
    spendingMonthLabel: "$3,420",
    spendingPaceLabel: "Day 13 · 41%",
    netWorthLabel: "$91,800",
    accountCountLabel: "3 accounts",
    topBills: [
      { initial: "M", name: "Mortgage", amountLabel: "$2,490" },
      { initial: "S", name: "Studio Insurance", amountLabel: "$185" },
    ],
    topCategories: [
      { name: "Client Samples", amountLabel: "$790" },
      { name: "Groceries", amountLabel: "$540" },
    ],
    recentTransactions: [
      {
        id: "tx-hannah-1",
        merchant: "PCC Community Markets",
        meta: "Dec 13 · Groceries · Chase Preferred",
        amount: -124.3,
        amountLabel: "-$124.30",
        type: "expense",
      },
      {
        id: "tx-hannah-2",
        merchant: "Madison Park Retainer",
        meta: "Dec 11 · Studio Income · Checking",
        amount: 5500,
        amountLabel: "+$5,500",
        type: "income",
      },
    ],
  },
  connections: [
    {
      id: "gmail",
      name: "Gmail",
      connected: true,
      accountLabel: "hannah@parkstudio.example",
      description: "Read, triage, and draft email threads",
    },
    {
      id: "apple-calendar",
      name: "Apple Calendar",
      connected: true,
      accountLabel: "iCloud · 2 calendars",
      description: "Sync iCloud events on this iPhone",
    },
    {
      id: "google-calendar",
      name: "Google Calendar",
      connected: false,
      description: "Read events and schedule meetings",
    },
  ],
};

export const SAMIRA_PROFILE: DemoProfile = {
  id: "samira",
  roleSummary: "Brand-new disconnected user (empty onboarding state)",
  bestFor: [
    "First-run onboarding & welcome starter prompts",
    "Empty states across Jobs, Goals, Workspace, Finances, and Connections",
    "OAuth connection handoffs mid-conversation",
  ],
  user: {
    firstName: "Samira",
    fullName: "Samira Haddad",
    email: "samira@example.com",
    githubHandle: null,
    homeCity: "Chicago, IL",
    timezone: "America/Chicago",
    primaryResidence: "Chicago, IL",
    planPreferences: "",
    memories: [],
  },
  projects: [],
  goals: [],
  coderJob: null,
  backgroundJobs: [],
  wikiPages: [],
  finances: {
    connected: false,
    syncedAgoLabel: "Not connected",
    billsTotalLabel: "$0",
    billsPaidLabel: "$0",
    spendingMonthLabel: "$0",
    spendingPaceLabel: "Connect a bank",
    netWorthLabel: "$0",
    accountCountLabel: "0 accounts",
    topBills: [],
    topCategories: [],
    recentTransactions: [],
  },
  connections: [
    {
      id: "gmail",
      name: "Gmail",
      connected: false,
      description: "Read, triage, and draft email threads",
    },
    {
      id: "github",
      name: "GitHub",
      connected: false,
      description: "Repos, issues, branches, and pull requests",
    },
    {
      id: "google-calendar",
      name: "Google Calendar",
      connected: false,
      description: "Read events and schedule meetings",
    },
    {
      id: "apple-calendar",
      name: "Apple Calendar",
      connected: false,
      description: "Sync iCloud events on this iPhone",
    },
  ],
};

export const DEVON_PROFILE: DemoProfile = {
  id: "devon",
  roleSummary: "Independent creator, video essayist & newsletter publisher",
  bestFor: [
    "Creator-only workflows with zero code/GitHub dependencies",
    "Sponsor prospecting lists, brand deal contract PDFs, and pricing decisions",
    "Voice-preserving newsletter drafting and irregular freelance cashflow",
  ],
  user: {
    firstName: "Devon",
    fullName: "Devon Morales",
    email: "devon@studio-morales.example",
    githubHandle: null,
    homeCity: "Los Angeles, CA",
    timezone: "America/Los_Angeles",
    primaryResidence: "Los Angeles, CA",
    planPreferences:
      "Keep my essay voice punchy and conversational — no corporate filler. Always flag usage-rights and payment terms in brand contracts.",
    memories: [
      "Publishes a weekly design & creative-tech YouTube channel (145k subs) and newsletter (38k readers).",
      "Standard sponsor rate: $6,500 per newsletter placement, $9,500 per YouTube mid-roll; never grants perpetual paid ad rights.",
      "Sets aside 30% of every sponsor invoice into a dedicated quarterly tax savings account.",
    ],
  },
  projects: [
    {
      id: "proj-q1-sponsors",
      name: "Q1 Sponsor Pipeline",
      iconKey: "megaphone",
      color: "amber",
      status: "active",
      priority: "high",
      targetDate: "2027-01-20",
      instructions:
        "Target 12 high-craft hardware, audio, and creative-tool sponsors for Jan–Mar slots.",
      openIssueCount: 6,
    },
    {
      id: "proj-analog-essay",
      name: "Analog Tools Video Essay",
      iconKey: "film",
      color: "violet",
      status: "active",
      priority: "medium",
      targetDate: "2027-01-08",
      instructions:
        "20-minute deep dive on tactile design instruments. Keep script grounded in real interviews.",
      openIssueCount: 3,
    },
  ],
  goals: [
    {
      id: "goal-book-q1-slots",
      title: "Book 10 of 12 Q1 sponsor slots",
      status: "active",
      targetDate: "2027-01-15",
      pacingLabel: "On track",
      projectId: "proj-q1-sponsors",
      projectName: "Q1 Sponsor Pipeline",
      notes: "7 signed, 3 negotiating redlines.",
    },
    {
      id: "goal-45k-readers",
      title: "Grow newsletter to 45,000 readers",
      status: "active",
      targetDate: "2027-03-31",
      pacingLabel: "Ahead",
      projectId: "proj-analog-essay",
      projectName: "Analog Tools Video Essay",
      notes: "38.4k active readers, 54% open rate.",
    },
  ],
  coderJob: null,
  thinkingDecision: ELENA_PROFILE.thinkingDecision,
  contractAnalysis: ELENA_PROFILE.contractAnalysis,
  prospectingList: ELENA_PROFILE.prospectingList,
  backgroundJobs: [
    {
      id: "job-sponsor-prospects",
      title: "Q1 design-brand sponsor shortlist",
      timestamp: "12m",
      preview:
        "list-builder verified 18 marketing leads and saved Q1_Sponsor_Prospects.csv.",
      projectName: "Q1 Sponsor Pipeline",
      statusDot: "done",
    },
    {
      id: "job-invoice-check",
      title: "Weekly unpaid sponsor invoice check",
      timestamp: "Mondays",
      preview:
        "Flagged 1 Net-30 invoice (4 days past due) and drafted a polite reminder.",
      projectName: "Q1 Sponsor Pipeline",
      statusDot: "scheduled",
      scheduleSummary: "Mondays at 9:00 AM PT",
    },
  ],
  wikiPages: [
    {
      id: "wiki-rate-card",
      title: "2027 Sponsor Rate Card & Terms",
      parentId: null,
      markdown:
        "# Rate Card\n\n- Newsletter primary slot: $6,500\n- YouTube integration: $9,500\n- Usage rights: organic only; paid whitelisting +50% per 90 days.",
    },
  ],
  finances: {
    connected: true,
    syncedAgoLabel: "Synced 6m ago",
    billsTotalLabel: "$3,180",
    billsPaidLabel: "$2,800",
    spendingMonthLabel: "$3,290",
    spendingPaceLabel: "Day 13 · 40%",
    netWorthLabel: "$118,200",
    accountCountLabel: "4 accounts",
    topBills: [
      { initial: "S", name: "Edit Studio Loft", amountLabel: "$2,800" },
      { initial: "A", name: "Adobe & Frame.io", amountLabel: "$115" },
    ],
    topCategories: [
      { name: "Gear & Studio", amountLabel: "$890" },
      { name: "Groceries", amountLabel: "$540" },
    ],
    recentTransactions: [
      {
        id: "tx-devon-1",
        merchant: "Kanso Brand Retainer",
        meta: "Dec 12 · Sponsor Income · Mercury",
        amount: 6500,
        amountLabel: "+$6,500",
        type: "income",
      },
      {
        id: "tx-devon-2",
        merchant: "B&H Photo Video",
        meta: "Dec 11 · Studio Gear · Chase Ink",
        amount: -349,
        amountLabel: "-$349.00",
        type: "expense",
      },
    ],
  },
  connections: [
    {
      id: "gmail",
      name: "Gmail",
      connected: true,
      accountLabel: "devon@studio-morales.example",
      description: "Read, triage, and draft email threads",
    },
    {
      id: "google-calendar",
      name: "Google Calendar",
      connected: true,
      accountLabel: "Studio & Shoots",
      description: "Read events and schedule meetings",
    },
    {
      id: "apple-calendar",
      name: "Apple Calendar",
      connected: false,
      description: "Sync iCloud events on this iPhone",
    },
  ],
};

export const DEMO_PROFILES: Record<DemoProfileId, DemoProfile> = {
  elena: ELENA_PROFILE,
  devon: DEVON_PROFILE,
  marcus: MARCUS_PROFILE,
  hannah: HANNAH_PROFILE,
  samira: SAMIRA_PROFILE,
};

export const DEFAULT_APP_STORE_DEMO_PROFILE = ELENA_PROFILE;
