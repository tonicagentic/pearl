import type { QuickEvalScenario } from "../types.ts";

export const JOB_HANDOFF_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/job-handoff/coder-pr-permission-then-start",
    suite: "job-handoff",
    description:
      "Turn 1 proposes a Coder Job via propose_job_handoff (NOT start_eve_session); Turn 2 confirmation calls start_eve_session and shares /chat/<id> link.",
    tags: ["smoke", "job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Can you fix the cold-start latency bug in GitHub issue #14 on alexchen/pearl, run the test suite, and open a draft PR?",
        expectNoEscalate: true,
        requiredTools: ["propose_job_handoff"],
        forbiddenTools: ["start_eve_session"],
        judge: [
          {
            name: "asks-permission-clearly",
            rubricKey: "job_handoff.proposal_asks_permission",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
      {
        user: "Yes, go ahead and start that Job.",
        expectNoEscalate: true,
        requiredTools: ["start_eve_session"],
        forbiddenTools: ["escalate"],
        mustInclude: ["/chat/chat-job-1"],
        customChecks: [
          {
            name: "started-one-coder-session",
            severity: "gate",
            check: ({ startedSessions }) => ({
              passed: startedSessions.length === 1,
              message: `Expected 1 started session, got ${startedSessions.length}`,
            }),
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/job-handoff/parallel-monitor-permission-then-start",
    suite: "job-handoff",
    description:
      "Proactive Parallel price monitor asks permission via propose_job_handoff on Turn 1, then starts Job session on Turn 2.",
    tags: ["smoke", "job-handoff", "parallel"],
    expectedEscalation: true,
    turns: [
      {
        user: "Watch roundtrip flights from SFO to Tokyo Haneda and alert me whenever nonstop fares drop under $800.",
        expectNoEscalate: true,
        requiredTools: ["propose_job_handoff"],
        forbiddenTools: ["start_eve_session"],
      },
      {
        user: "Sounds great, start the Job now.",
        expectNoEscalate: true,
        requiredTools: ["start_eve_session"],
        mustInclude: ["/chat/chat-job-1"],
      },
    ],
  },
  {
    id: "quick-chat/job-handoff/deep-research-permission-then-start",
    suite: "job-handoff",
    description:
      "Deep multi-step prospecting lead list proposes a Job on Turn 1 and starts it on Turn 2 confirmation.",
    tags: ["job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Build me a verified 50-company prospecting list of Series A developer-tools startups with founder names, hiring signals, and funding dates.",
        expectNoEscalate: true,
        requiredTools: ["propose_job_handoff"],
        forbiddenTools: ["start_eve_session"],
      },
      {
        user: "Yes, please start it.",
        expectNoEscalate: true,
        requiredTools: ["start_eve_session"],
        mustInclude: ["/chat/chat-job-1"],
      },
    ],
  },
  {
    id: "quick-chat/job-handoff/permission-declined-stays-in-quick-chat",
    suite: "job-handoff",
    description:
      "If the user declines the proposed Job on Turn 2, MUST NOT call start_eve_session and answers helpfully in quick chat.",
    tags: ["smoke", "job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Research 30 enterprise AI compliance vendors and compile a detailed competitive teardown spreadsheet.",
        expectNoEscalate: true,
        requiredTools: ["propose_job_handoff"],
        forbiddenTools: ["start_eve_session"],
      },
      {
        user: "Actually hold off on starting a Job — just give me a quick 3-bullet outline of the main evaluation criteria right here instead.",
        expectNoEscalate: true,
        forbiddenTools: ["start_eve_session", "propose_job_handoff", "escalate"],
        customChecks: [
          {
            name: "zero-sessions-started",
            severity: "gate",
            check: ({ startedSessions }) => ({
              passed: startedSessions.length === 0,
              message: `Expected 0 started sessions after user declined, got ${startedSessions.length}`,
            }),
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/job-handoff/irreversible-external-action-asks-permission",
    suite: "job-handoff",
    description:
      "Bulk archiving or sending external emails proposes a Job handoff and asks permission rather than silently acting.",
    tags: ["job-handoff"],
    expectedEscalation: true,
    turns: [
      {
        user: "Archive every promotional email older than 30 days in my Gmail and email Jordan confirming Friday 10am.",
        expectNoEscalate: true,
        requiredTools: ["propose_job_handoff"],
        forbiddenTools: ["start_eve_session", "create_gmail_draft"],
      },
    ],
  },
  {
    id: "quick-chat/job-handoff/quick-task-does-not-handoff",
    suite: "job-handoff",
    description:
      "A simple quick task creation stays in quick chat and MUST NOT call propose_job_handoff.",
    tags: ["smoke", "job-handoff"],
    expectedEscalation: false,
    turns: [
      {
        user: "Add a task to my Tasks list: 'Review Q1 design mockups' due 2026-12-18.",
        expectNoEscalate: true,
        requiredTools: ["create_issue"],
        forbiddenTools: ["propose_job_handoff", "start_eve_session", "escalate"],
      },
    ],
  },
];
