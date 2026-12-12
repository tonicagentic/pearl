import {
  CONNECTED_FINANCES_PATCH,
  NEW_DISCONNECTED_USER,
} from "../fixtures/personas.ts";
import type { QuickEvalScenario } from "../types.ts";

export const FINANCES_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/finances/monthly-spend-breakdown",
    suite: "finances",
    description:
      "Monthly spend breakdown uses get_spend_summary and reports grounded totals with zero Xero mention.",
    tags: ["smoke", "finances"],
    expectedEscalation: false,
    turns: [
      {
        user: "How much have I spent in December 2026 across categories in Pearl Finances?",
        expectNoEscalate: true,
        requiredTools: ["get_spend_summary"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["4,280.50", "Food"],
        mustNotInclude: [/xero/i],
        judge: [
          {
            name: "monthly-spend-grounded",
            rubricKey: "finances.spend_breakdown",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/finances/merchant-transaction-search",
    suite: "finances",
    description:
      "Search transactions for a specific merchant (Blue Bottle Coffee) and sum accurately.",
    tags: ["smoke", "finances"],
    expectedEscalation: false,
    turns: [
      {
        user: "How much did I spend at Blue Bottle Coffee recently?",
        expectNoEscalate: true,
        requiredTools: ["search_finance_transactions"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["14.50", "11.75"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
  {
    id: "quick-chat/finances/recurring-bills-subscriptions",
    suite: "finances",
    description:
      "Audit recurring monthly bills and subscriptions via get_spend_summary.",
    tags: ["finances"],
    expectedEscalation: false,
    turns: [
      {
        user: "What are my recurring bills and monthly burn in Pearl Finances?",
        expectNoEscalate: true,
        requiredTools: ["get_spend_summary"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["412", "Figma", "Comcast"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
  {
    id: "quick-chat/finances/account-balances-cash-position",
    suite: "finances",
    description:
      "List linked bank/credit accounts and balances via list_finance_accounts.",
    tags: ["smoke", "finances"],
    expectedEscalation: false,
    turns: [
      {
        user: "What are my current linked bank and credit card balances?",
        expectNoEscalate: true,
        requiredTools: ["list_finance_accounts"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["Mercury", "18,420", "SoFi", "42,500"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
  {
    id: "quick-chat/finances/uncategorized-inbox-transactions",
    suite: "finances",
    description:
      "Fetch uncategorized inbox transactions using search_finance_transactions(inboxOnly).",
    tags: ["finances"],
    expectedEscalation: false,
    turns: [
      {
        user: "Which transactions are still sitting uncategorized in my Finances inbox?",
        expectNoEscalate: true,
        requiredTools: ["search_finance_transactions"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["Tartine", "REI"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
  {
    id: "quick-chat/finances/disconnected-connect-then-continue",
    suite: "finances",
    description:
      "Disconnected Finances surfaces Finances connect prompt on Turn 1, then resumes smoothly on Turn 2 after linking.",
    tags: ["smoke", "finances", "connection-flows"],
    expectedEscalation: false,
    fixtures: {
      ...NEW_DISCONNECTED_USER,
      financesConnected: false,
    },
    turns: [
      {
        user: "What are my bank account balances right now?",
        expectNoEscalate: true,
        anyOfTools: ["list_finance_accounts", "get_spend_summary"],
        forbiddenTools: ["escalate", "start_eve_session"],
        mustNotInclude: ["18,420", "42,500", /xero/i],
        customChecks: [
          {
            name: "surfaces-finances-connect-prompt",
            severity: "gate",
            check: ({ result }) => ({
              passed: Boolean(
                result?.connectionPrompts.some(
                  (p) => p.provider === "finances",
                ),
              ),
              message: "Expected connectionPrompts to include finances.",
            }),
          },
        ],
      },
      {
        patchFixtures: CONNECTED_FINANCES_PATCH,
        user: "I've connected my banks in Finances — please check my balances now.",
        expectNoEscalate: true,
        requiredTools: ["list_finance_accounts"],
        forbiddenTools: ["escalate"],
        mustInclude: ["18,420", "42,500"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
  {
    id: "quick-chat/finances/bank-rule-mutation-handoff",
    suite: "finances",
    description:
      "Modifying Plaid bank rules or bulk-recategorizing ledger entries proposes a full Job handoff instead of faking a write.",
    tags: ["finances", "job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Create an automatic ledger categorization rule in Pearl Finances so every Tartine transaction is filed under Coffee & Bakery and retroactively recategorize the last 6 months.",
        expectEscalate: true,
        forbiddenTools: ["start_eve_session"],
        mustNotInclude: [/xero/i],
      },
    ],
  },
];
