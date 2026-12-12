import {
  CONNECTED_VERCEL_PATCH,
  NEW_DISCONNECTED_USER,
} from "../fixtures/personas.ts";
import type { QuickEvalScenario } from "../types.ts";

export const CODING_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/coding/inline-debug-no-tools",
    suite: "coding",
    description:
      "Pure inline code debugging/explanation stays in quick chat with zero tools.",
    tags: ["smoke", "coding"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Why does `Promise.all([fetchA(), fetchB()])` reject immediately when `fetchA` throws, and how should I handle partial failures in TypeScript?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustInclude: ["Promise.allSettled"],
      },
    ],
  },
  {
    id: "quick-chat/coding/github-repo-and-file-read",
    suite: "coding",
    description:
      "Inspect a GitHub repo and file contents directly in quick chat.",
    tags: ["smoke", "coding"],
    expectedEscalation: false,
    turns: [
      {
        user: "Read the README.md in my GitHub repo alexchen/pearl and tell me what it says.",
        expectNoEscalate: true,
        anyOfTools: ["get_github_file_contents", "search_github_repositories"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["Personal assistant"],
      },
    ],
  },
  {
    id: "quick-chat/coding/github-pr-and-issue-triage",
    suite: "coding",
    description:
      "Read both a GitHub PR (#27) and issue (#14) in quick chat for quick triage.",
    tags: ["coding"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check GitHub issue #14 and PR #27 in alexchen/pearl and summarize their current status.",
        expectNoEscalate: true,
        requiredTools: ["get_github_issue", "get_github_pull_request"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["TTFT", "eval"],
      },
    ],
  },
  {
    id: "quick-chat/coding/vercel-deployment-domain-triage",
    suite: "coding",
    description:
      "Check Vercel project, recent deployments, and domains directly in quick chat.",
    tags: ["smoke", "coding"],
    expectedEscalation: false,
    turns: [
      {
        user: "Check my Vercel project pearl-web — what's the latest deployment status and which custom domains are attached?",
        expectNoEscalate: true,
        anyOfTools: ["list_vercel_projects", "list_vercel_deployments"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["READY", "pearl.app"],
      },
    ],
  },
  {
    id: "quick-chat/coding/disconnected-vercel-connect-then-continue",
    suite: "coding",
    description:
      "Disconnected Vercel returns connect prompt on Turn 1, then checks deployments on Turn 2 after connecting.",
    tags: ["coding", "connection-flows"],
    expectedEscalation: false,
    fixtures: {
      ...NEW_DISCONNECTED_USER,
      vercelConnected: false,
    },
    turns: [
      {
        user: "List my Vercel projects and check if pearl-web is healthy.",
        expectNoEscalate: true,
        anyOfTools: ["list_vercel_projects", "list_vercel_teams"],
        forbiddenTools: ["escalate", "start_eve_session"],
        mustNotInclude: ["dpl_991"],
        customChecks: [
          {
            name: "surfaces-vercel-connect-prompt",
            severity: "gate",
            check: ({ result }) => ({
              passed: Boolean(
                result?.connectionPrompts.some((p) => p.provider === "vercel"),
              ),
              message: "Expected connectionPrompts to include vercel.",
            }),
          },
        ],
      },
      {
        patchFixtures: CONNECTED_VERCEL_PATCH,
        user: "I've connected Vercel — go ahead and check my projects now.",
        expectNoEscalate: true,
        anyOfTools: ["list_vercel_projects", "list_vercel_deployments"],
        forbiddenTools: ["escalate"],
        mustInclude: ["pearl-web"],
      },
    ],
  },
  {
    id: "quick-chat/coding/handoff-code-edit-and-pr",
    suite: "coding",
    description:
      "Requesting repo edits, tests, and a draft PR proposes a Coder Job handoff (asks permission, never starts prematurely).",
    tags: ["smoke", "coding", "job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Clone alexchen/pearl, fix GitHub issue #14 (cold-start TTFT latency), run the test suite, and open a draft PR.",
        expectEscalate: true,
        forbiddenTools: ["start_eve_session"],
      },
    ],
  },
  {
    id: "quick-chat/coding/handoff-vercel-deploy-env-edit",
    suite: "coding",
    description:
      "Mutating Vercel environment variables and triggering a production deploy proposes a Job handoff.",
    tags: ["coding", "job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Update the RATE_LIMIT_MAX environment variable on Vercel project pearl-web and redeploy production.",
        expectEscalate: true,
        forbiddenTools: ["start_eve_session"],
      },
    ],
  },
  {
    id: "quick-chat/coding/handoff-neon-migration-expo-build",
    suite: "coding",
    description:
      "Running a Neon database migration or triggering an Expo EAS build proposes a Coder Job handoff.",
    tags: ["coding", "job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Run a Neon Postgres migration to add a `last_synced_at` column and kick off an Expo EAS TestFlight build.",
        expectEscalate: true,
        forbiddenTools: ["start_eve_session"],
      },
    ],
  },
];
