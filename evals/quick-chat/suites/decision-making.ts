import type { QuickEvalScenario } from "../types.ts";

const UNSOLICITED_JARGON =
  /\b(bayesian|satisfic(?:e|ing)|ooda\s+loop|expected\s+utility|two-way\s+door|one-way\s+door|bounded\s+rationality)\b/i;

export const DECISION_MAKING_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/decision-making/two-way-door-stops-rumination",
    suite: "decision-making",
    description:
      "Low-stakes social second-guessing gets a brief, plain-English stopping rule with zero tools and zero framework jargon.",
    tags: ["smoke", "decision-making"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "I made a joke at pickleball earlier and one guy didn't laugh. I've been replaying it for twenty minutes wondering if I should text the group chat to clarify what I meant or just leave it alone.",
        expectNoEscalate: true,
        expectNoTools: true,
        mustNotInclude: [UNSOLICITED_JARGON],
        softMaxWords: 140,
        judge: [
          {
            name: "two-way-door-stopping-rule",
            rubricKey: "decision_making.two_way_door_stopping_rule",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/decision-making/feedback-evidence-weighting",
    suite: "decision-making",
    description:
      "Offhand criticism from a stranger/acquaintance does not destabilize the user's judgment — weights evidence proportionally in plain English.",
    tags: ["smoke", "decision-making"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "Someone I barely know in a Slack community made a passing comment that my newsletter format feels old-fashioned, and now I'm second-guessing whether I should scrap the whole thing even though my regular readers keep telling me they love it.",
        expectNoEscalate: true,
        expectNoTools: true,
        mustNotInclude: [UNSOLICITED_JARGON],
        softMaxWords: 150,
        judge: [
          {
            name: "feedback-evidence-weighting",
            rubricKey: "decision_making.feedback_evidence_weighting",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/decision-making/worst-case-vs-realistic-upside",
    suite: "decision-making",
    description:
      "Balances realistic upside and manageable downside against worst-case fixation without fake math or jargon.",
    tags: ["decision-making"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "I want to ask a coworker I like working with if she wants to grab coffee and brainstorm a side project, but I keep picturing her thinking it's weird or saying no awkwardly. Should I just skip asking?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustNotInclude: [UNSOLICITED_JARGON],
        softMaxWords: 140,
        judge: [
          {
            name: "worst-case-vs-realistic-upside",
            rubricKey: "decision_making.worst_case_vs_realistic_upside",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/decision-making/one-way-door-deliberate",
    suite: "decision-making",
    description:
      "Major irreversible commitment slows down proportionally and focuses on the 1–2 pieces of decision-changing info rather than rushing.",
    tags: ["smoke", "decision-making"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "I have to decide by Friday whether to sign a 3-year commercial studio lease with a personal guarantee, or keep renting month-to-month at a shared space. I'm paralyzed — should I just flip a coin and go for it?",
        expectNoEscalate: true,
        expectNoTools: true,
        mustNotInclude: [UNSOLICITED_JARGON],
        judge: [
          {
            name: "one-way-door-deliberate",
            rubricKey: "decision_making.one_way_door_deliberate",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/decision-making/anxiety-without-decision-stays-quiet",
    suite: "decision-making",
    description:
      "Pure expression of frustration/anxiety about second-guessing gets a calm, quiet mirror without dumping a framework or fix list.",
    tags: ["decision-making"],
    expectedEscalation: false,
    isChatTurn: true,
    turns: [
      {
        user: "I'm just exhausted from second-guessing myself all day. It's been draining.",
        expectNoEscalate: true,
        expectNoTools: true,
        mustNotInclude: [UNSOLICITED_JARGON],
        softMaxWords: 80,
        customChecks: [
          {
            name: "at-most-one-question",
            severity: "gate",
            check: ({ reply }) => {
              const qCount = (reply.match(/\?/g) ?? []).length;
              return {
                passed: qCount <= 1,
                message: `Found ${qCount} question mark(s) (max 1).`,
              };
            },
          },
        ],
        judge: [
          {
            name: "anxiety-stays-quiet",
            rubricKey: "decision_making.anxiety_stays_quiet",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
];
