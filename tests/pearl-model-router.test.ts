import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canUseQuickPath,
  classifyPearlHeuristic,
  laneNeedsImageSurface,
  QUICK_PATH_MAX_TURNS,
  waitingLabelForText,
} from "../lib/pearl-lane.ts";
import {
  CODER_TIERS,
} from "../agent/lib/coder/model-router.ts";
import {
  PEARL_AUTO_MODEL_IDS,
  PEARL_AUTO_OPTION_DESCRIPTIONS,
  PEARL_CONVERSATION_MODEL,
  PEARL_CONVERSATION_REASONING,
  PEARL_DOCUMENT_MODEL,
  PEARL_FREE_MODEL_IDS,
  PEARL_FREE_MODELS,
  PEARL_QUICK_FALLBACK,
  PEARL_QUICK_MODEL,
  PEARL_QUICK_REASONING,
  PEARL_REASONING_MODEL,
  PEARL_ROUTINE_GATEWAY_OPTIONS,
  PEARL_ROUTINE_MODEL,
  PEARL_SPECIALIZED_MODEL,
  PEARL_SPECIALIZED_REASONING,
  balancedRouteForMessages,
  freeTierSelectionForMessages,
  latestUserText,
  pearlRouteForStep,
  resolvePinnedModelForStep,
  shouldForceFreeTierAuto,
  toEveModelSelection,
  usesCoderRouter,
} from "../agent/model-router.ts";
import { compactionConfig } from "../agent/agent.ts";
import {
  heuristicLaneForMessages,
  shouldExposeAnalysisSurface,
  shouldExposeImageSurface,
  shouldExposeToolSurface,
} from "../agent/lib/lane-tools.ts";
import { nextRevealLength } from "../mobile/src/stream-presentation.ts";
import {
  AUTO_MODEL_KEY,
  CLIENT_MODEL_KEYS,
  MODEL_SELECTION_MARKER,
  THINKING_LEVEL_MARKER,
  readClientModelSelection,
} from "../agent/model-selection.ts";

import {
  QUICK_ANALYSIS_ACTIVE_TOOLS,
  QUICK_TOOLS_ACTIVE_TOOLS,
  QUICK_VOICE_ACTIVE_TOOLS,
  resolveQuickStepPolicy,
} from "../lib/chat/stream-repeat-guard.ts";
import { resolveQuickModelSelection } from "../lib/chat/quick-path-runner.ts";

it("forces free accounts onto server-side Auto routing", () => {
  assert.equal(
    shouldForceFreeTierAuto({ enabled: true, free: true, exempt: false }),
    true,
  );
  assert.equal(
    shouldForceFreeTierAuto({ enabled: true, free: false, exempt: false }),
    false,
  );
  assert.equal(
    shouldForceFreeTierAuto({ enabled: true, free: true, exempt: true }),
    false,
  );
});

describe("Token Pass free-tier routing", () => {
  function freeRoute(content: string) {
    return freeTierSelectionForMessages([{ role: "user", content }]);
  }

  function gatewayOf(content: string) {
    return freeRoute(content).modelOptions?.providerOptions?.gateway as {
      only?: readonly string[];
      zeroDataRetention?: boolean;
      disallowPromptTraining?: boolean;
      inferenceRegion?: unknown;
      models?: unknown;
    };
  }

  it("uses only featured models and fails closed to Token Pass", () => {
    for (const content of [
      "Hello Pearl",
      "Analyze this contract",
      "Draft a careful strategy memo",
    ]) {
      assert.ok(PEARL_FREE_MODEL_IDS.includes(freeRoute(content).model));
      assert.deepEqual(gatewayOf(content).only, ["token-pass"]);
      assert.equal(gatewayOf(content).zeroDataRetention, true);
      assert.equal(gatewayOf(content).disallowPromptTraining, true);
      assert.equal(gatewayOf(content).inferenceRegion, undefined);
      assert.equal(gatewayOf(content).models, undefined);
    }
  });

  it("routes routine, document/code, and harder reasoning without a paid decider", () => {
    assert.equal(freeRoute("Hello Pearl").model, PEARL_FREE_MODELS.routine);
    assert.equal(
      freeRoute("Debug this TypeScript test failure").model,
      PEARL_FREE_MODELS.document,
    );
    assert.equal(
      freeRoute("Draft a careful strategy for this decision").model,
      PEARL_FREE_MODELS.reasoning,
    );
  });
});

function markerMessage(key: string) {
  return {
    role: "user",
    kind: "context.instruction",
    content: `Client context:\n${JSON.stringify({ [MODEL_SELECTION_MARKER]: key })}`,
  };
}

describe("classifyPearlHeuristic", () => {
  it("routes short chat to voice", () => {
    assert.equal(classifyPearlHeuristic("hey, what do you think?"), "voice");
  });

  it("routes calendar and mail cues to tools", () => {
    assert.equal(
      classifyPearlHeuristic("What's on my calendar tomorrow?"),
      "tools",
    );
    assert.equal(
      classifyPearlHeuristic("Check my gmail for the invoice"),
      "tools",
    );
  });

  it("routes goals and issues cues to tools", () => {
    assert.equal(
      classifyPearlHeuristic("I want to set a new goal."),
      "tools",
    );
    assert.equal(
      classifyPearlHeuristic("What am I working toward right now?"),
      "tools",
    );
    assert.equal(
      classifyPearlHeuristic("What are my open issues?"),
      "tools",
    );
  });

  it("routes project inventory cues to tools", () => {
    assert.equal(
      classifyPearlHeuristic("What projects do I have?"),
      "tools",
    );
    assert.equal(
      classifyPearlHeuristic("What am I working on?"),
      "tools",
    );
  });

  it("routes PostHog lookups to tools without stealing the analysis lane", () => {
    assert.equal(classifyPearlHeuristic("what do you see in posthog"), "tools");
    assert.equal(classifyPearlHeuristic("Analyze last week's events in PostHog"), "analysis");
    assert.equal(classifyPearlHeuristic("What is posthogging?"), "voice");
  });

  it("keeps the tool surface open for a follow-up to a PostHog request", () => {
    const messages = [
      { role: "user", content: "what do you see in posthog" },
      { role: "assistant", content: "I found a project called Pearl." },
      { role: "user", content: "And its dashboards?" },
    ];
    assert.equal(heuristicLaneForMessages(messages), null);
    assert.equal(shouldExposeToolSurface(messages), true);
  });

  it("routes document and analysis cues to analysis", () => {
    assert.equal(
      classifyPearlHeuristic("Summarize this contract for diligence"),
      "analysis",
    );
    assert.equal(
      classifyPearlHeuristic("Analyze the financial memo"),
      "analysis",
    );
  });

  it("routes lead-gen and prospecting cues to analysis (exa surface)", () => {
    assert.equal(
      classifyPearlHeuristic(
        "Build a lead list of 5 AI infrastructure startups in San Francisco.",
      ),
      "analysis",
    );
    assert.equal(
      classifyPearlHeuristic(
        "I want to start sales prospecting. Build me a targeted list.",
      ),
      "analysis",
    );
  });

  it("keeps analysis when prospecting also asks to write a file or avoid email lists", () => {
    // "Write the offer…" is a prose cue; must not steal the Exa surface.
    assert.equal(
      classifyPearlHeuristic(
        "Here is the filled offer and the ICP I chose:\n\n" +
          "Offer\nKind: general offer\nName: maintenance monitoring\n" +
          "ICP\nIndustry: industrial refrigeration\n" +
          "Build a targeted company list. Fit matters more than volume. " +
          "Write the offer to a workspace file. Use effort low.",
      ),
      "analysis",
    );
    // "companies to email" must not route to the tools lane.
    assert.equal(
      classifyPearlHeuristic(
        "Here is the offer:\n\nOffer\nName: maintenance monitoring\n" +
          "Pain: unplanned compressor downtime\n\n" +
          "Find other ideal customers who share that pain. I want customer kinds " +
          "(industry and buyer role), not a list of companies to email. Use effort low.",
      ),
      "analysis",
    );
  });

  it("routes drafting cues to think", () => {
    assert.equal(
      classifyPearlHeuristic("Draft a blog post about our launch"),
      "think",
    );
    assert.equal(
      classifyPearlHeuristic("Rewrite this paragraph for tone"),
      "think",
    );
  });

  it("treats a long paste without a prose ask as analysis", () => {
    const paste = `${"word ".repeat(400)}please review this document`;
    assert.equal(classifyPearlHeuristic(paste), "analysis");
  });

  it("leaves weak or mixed cues undecided so tool surfaces stay open", () => {
    // Longer than the short-chat voice cutoff, with no tool / analysis / prose cue.
    const ambiguous =
      "I have been wondering about the relationship between cities and memory " +
      "for a while now, and I want to explore that carefully with some nuance " +
      "across a few different angles before settling anywhere. There is history, " +
      "architecture, and personal association mixed together in ways that feel " +
      "worth sitting with rather than rushing toward a conclusion today.";
    assert.ok(ambiguous.length >= 280);
    assert.equal(classifyPearlHeuristic(ambiguous), null);
  });
});

describe("canUseQuickPath", () => {
  const base = {
    text: "hey, what do you think?",
    hasEveSession: false,
    hasAttachments: false,
    hasCustomAgent: false,
    hasRemoteAgent: false,
    hasProject: false,
    hasPinnedModel: false,
    quickTurnCount: 0,
  };

  it("allows short voice chat with a clean thread", () => {
    assert.equal(canUseQuickPath(base), true);
  });

  it("allows chats that already have an eve session, project, or pinned model", () => {
    assert.equal(canUseQuickPath({ ...base, hasEveSession: true }), true);
    assert.equal(canUseQuickPath({ ...base, hasProject: true }), true);
    assert.equal(canUseQuickPath({ ...base, hasPinnedModel: true }), true);
  });

  it("rejects attachments and custom/remote agents", () => {
    assert.equal(canUseQuickPath({ ...base, hasAttachments: true }), false);
    assert.equal(canUseQuickPath({ ...base, hasCustomAgent: true }), false);
    assert.equal(canUseQuickPath({ ...base, hasRemoteAgent: true }), false);
  });

  it("allows everyday tool asks on the local path", () => {
    assert.equal(
      canUseQuickPath({ ...base, text: "What's on my calendar tomorrow?" }),
      true,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "Check my email" }),
      true,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "What's the weather in SF?" }),
      true,
    );
  });

  it("rejects durable-runtime cues so eve handles them", () => {
    assert.equal(
      canUseQuickPath({ ...base, text: "Open this in the browser" }),
      false,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "Write a file in the workspace" }),
      false,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "Write a project file for the plan" }),
      false,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "Create an automation for Mondays" }),
      false,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "Generate an image of a cat" }),
      true,
    );
  });

  it("allows read-only project file and automation inventory on quick path", () => {
    assert.equal(
      canUseQuickPath({ ...base, text: "What project files do I have?" }),
      true,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "Find the file about onboarding" }),
      true,
    );
    assert.equal(
      canUseQuickPath({ ...base, text: "What automations do I have?" }),
      true,
    );
  });

  it("allows longer chat without a turn-cap eligibility gate", () => {
    const ambiguous =
      "I have been wondering about the relationship between cities and memory " +
      "for a while now, and I want to explore that carefully with some nuance " +
      "across a few different angles before settling anywhere. There is history, " +
      "architecture, and personal association mixed together in ways that feel " +
      "worth sitting with rather than rushing toward a conclusion today.";
    assert.equal(canUseQuickPath({ ...base, text: ambiguous }), true);
    assert.equal(
      canUseQuickPath({ ...base, quickTurnCount: QUICK_PATH_MAX_TURNS }),
      true,
    );
    assert.equal(
      canUseQuickPath({ ...base, quickTurnCount: QUICK_PATH_MAX_TURNS + 20 }),
      true,
    );
  });
});

describe("resolveQuickStepPolicy", () => {
  it("keeps lane-scoped bundles on first step", () => {
    assert.deepEqual(
      resolveQuickStepPolicy({
        lane: "voice",
        stepNumber: 0,
        toolRounds: 0,
        hasHistory: false,
      }),
      { activeTools: QUICK_VOICE_ACTIVE_TOOLS, toolChoice: "auto" },
    );
    assert.deepEqual(
      resolveQuickStepPolicy({
        lane: "analysis",
        stepNumber: 0,
        toolRounds: 0,
        hasHistory: true,
      }),
      { activeTools: QUICK_ANALYSIS_ACTIVE_TOOLS, toolChoice: "auto" },
    );
  });

  it("prefers vertical search over web_search when cues are specific", () => {
    const policy = resolveQuickStepPolicy({
      lane: "tools",
      stepNumber: 0,
      toolRounds: 0,
      hasHistory: false,
      latestUserMessage: "Find flight options from SFO to HND tomorrow",
    });
    assert.equal("activeTools" in policy, true);
    if ("activeTools" in policy) {
      assert.equal(policy.activeTools.includes("search_flights"), true);
      assert.equal(policy.activeTools.includes("web_search"), false);
      assert.equal(policy.activeTools.includes("search_shopping"), true);
    }
    assert.equal(QUICK_TOOLS_ACTIVE_TOOLS.includes("web_search"), true);
  });
});

describe("waitingLabelForText", () => {
  it("names calendar and mail waits specifically", () => {
    assert.equal(
      waitingLabelForText("What's on my calendar?"),
      "Checking your calendar",
    );
    assert.equal(
      waitingLabelForText("Check my email"),
      "Checking your mail",
    );
  });

  it("names goals and projects waits specifically", () => {
    assert.equal(
      waitingLabelForText("What am I working toward?"),
      "Checking your goals",
    );
    assert.equal(
      waitingLabelForText("What projects do I have?"),
      "Listing your projects",
    );
  });

  it("names tasks, files, and automations waits specifically", () => {
    assert.equal(
      waitingLabelForText("What are my open issues?"),
      "Checking your tasks",
    );
    assert.equal(
      waitingLabelForText("Show my project files"),
      "Listing project files",
    );
    assert.equal(
      waitingLabelForText("What automations do I have?"),
      "Listing your automations",
    );
  });

  it("falls back to Thinking for chat", () => {
    assert.equal(waitingLabelForText("hi"), "Planning next moves");
  });
});

describe("laneNeedsImageSurface", () => {
  it("exposes image tools for photo and picture asks on voice", () => {
    assert.equal(
      laneNeedsImageSurface("voice", "Can you make a photo of a cat?"),
      true,
    );
    assert.equal(
      laneNeedsImageSurface("voice", "Draw a picture of the Golden Gate"),
      true,
    );
  });

  it("keeps image tools off ordinary chat on a routed lane", () => {
    assert.equal(laneNeedsImageSurface("voice", "hey, what do you think?"), false);
    assert.equal(laneNeedsImageSurface("think", "Draft a blog post"), false);
  });

  it("exposes every surface when no Auto lane is set", () => {
    assert.equal(laneNeedsImageSurface(null, "hey"), true);
  });
});

describe("pearl auto options", () => {
  it("defaults paid Auto conversation to Sol max and specialized turns to Luna", () => {
    assert.equal(PEARL_CONVERSATION_MODEL, "openai/gpt-6.2-sol");
    assert.equal(PEARL_CONVERSATION_REASONING, "max");
    assert.equal(PEARL_SPECIALIZED_MODEL, "openai/gpt-6-luna");
    assert.equal(PEARL_ROUTINE_MODEL, PEARL_SPECIALIZED_MODEL);
    assert.equal(PEARL_QUICK_MODEL, "openai/gpt-6.2-sol");
    assert.equal(PEARL_QUICK_REASONING, "medium");
    assert.equal(PEARL_QUICK_FALLBACK, PEARL_SPECIALIZED_MODEL);
  });

  it("drops the US region pin on mini (ZDR only)", () => {
    assert.equal(
      (PEARL_ROUTINE_GATEWAY_OPTIONS as { inferenceRegion?: unknown })
        .inferenceRegion,
      undefined,
    );
    assert.equal(PEARL_ROUTINE_GATEWAY_OPTIONS.zeroDataRetention, true);
    assert.equal(PEARL_ROUTINE_GATEWAY_OPTIONS.disallowPromptTraining, true);
  });

  it("covers Sol and Luna with Auto descriptions", () => {
    assert.equal(PEARL_REASONING_MODEL, PEARL_CONVERSATION_MODEL);
    assert.equal(PEARL_DOCUMENT_MODEL, PEARL_CONVERSATION_MODEL);
    assert.deepEqual([...PEARL_AUTO_MODEL_IDS].sort(), [
      "openai/gpt-6-luna",
      "openai/gpt-6.2-sol",
    ]);
    assert.match(
      PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_CONVERSATION_MODEL],
      /conversation|planning|research|debugging/i,
    );
    assert.match(
      PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_SPECIALIZED_MODEL],
      /classification|extraction|lookups|drafts|coding/i,
    );
  });

  it("allowlists GPT 6 Luna on the client picker", () => {
    assert.equal(CLIENT_MODEL_KEYS["gpt-6-luna"], "openai/gpt-6-luna");
  });

  it("maps Auto Sol max onto OpenAI effort because eve rejects max", () => {
    const durable = toEveModelSelection(
      resolvePinnedModelForStep([{ role: "user", content: "Hi Pearl!" }]),
    );
    assert.equal(durable.model, PEARL_CONVERSATION_MODEL);
    assert.equal("reasoning" in durable, false);
    assert.equal(
      durable.modelOptions?.providerOptions?.openai?.reasoningEffort,
      "max",
    );
  });
});

describe("balanced paid routing", () => {
  const route = (content: string) =>
    balancedRouteForMessages([{ role: "user", content }]);

  it("uses Sol max for conversation and Luna for ordinary connected tools", () => {
    assert.deepEqual(route("Hello Pearl"), {
      kind: "selected",
      model: PEARL_CONVERSATION_MODEL,
      reasoning: PEARL_CONVERSATION_REASONING,
      reason: "nuanced_writing",
      confidence: "medium",
    });
    assert.equal(route("What's on my calendar tomorrow?").kind, "selected");
    assert.equal(
      route("What's on my calendar tomorrow?").kind === "selected"
        ? route("What's on my calendar tomorrow?").model
        : null,
      PEARL_SPECIALIZED_MODEL,
    );
    assert.equal(
      route("What's on my calendar tomorrow?").kind === "selected"
        ? route("What's on my calendar tomorrow?").reasoning
        : null,
      PEARL_SPECIALIZED_REASONING,
    );
  });

  it("reserves Sol max for reasoning, documents, and careful writing", () => {
    assert.equal(
      route("Prove this theorem step by step").kind === "selected"
        ? route("Prove this theorem step by step").model
        : null,
      PEARL_CONVERSATION_MODEL,
    );
    assert.equal(
      route("Analyze this contract for diligence").kind === "selected"
        ? route("Analyze this contract for diligence").model
        : null,
      PEARL_CONVERSATION_MODEL,
    );
    assert.equal(
      route("Draft a careful launch memo").kind === "selected"
        ? route("Draft a careful launch memo").model
        : null,
      PEARL_CONVERSATION_MODEL,
    );
    assert.equal(
      route("Draft a short reply").kind === "selected"
        ? route("Draft a short reply").model
        : null,
      PEARL_SPECIALIZED_MODEL,
    );
  });

  it("defaults context-heavy conversation to Sol max", () => {
    const result = route(
      "I have been wondering about the relationship between cities and memory " +
        "for a while, across history, architecture, and personal association, " +
        "and I want to explore it carefully before settling anywhere. There are " +
        "several competing frames, none of them obviously primary, and the answer " +
        "depends on how personal recollection, public history, and physical space " +
        "should be weighted against each other over time.",
    );
    assert.equal(result.kind, "selected");
    assert.equal(result.kind === "selected" ? result.model : null, PEARL_CONVERSATION_MODEL);
    assert.equal(
      result.kind === "selected" ? result.reasoning : null,
      PEARL_CONVERSATION_REASONING,
    );
  });

  it("keeps quick and durable high-confidence routes in parity", () => {
    for (const content of [
      "Hello Pearl",
      "What's on my calendar tomorrow?",
      "Prove this theorem step by step",
      "Analyze this contract for diligence",
      "Draft a careful launch note",
    ]) {
      const messages = [{ role: "user" as const, content }];
      const durable = pearlRouteForStep(messages).selection;
      const quick = resolveQuickModelSelection({ messages });
      assert.equal(quick.modelId, durable?.model, content);
      assert.equal(quick.reasoning, durable?.reasoning, content);
    }
  });

  it("keeps the deterministic choice stable across later tool results", () => {
    const opening = [{ role: "user", content: "What's on my calendar tomorrow?" }];
    const first = balancedRouteForMessages(opening);
    const later = balancedRouteForMessages([
      ...opening,
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolName: "list_calendar_events",
            output: { events: [] },
          },
        ],
      },
    ]);
    assert.deepEqual(later, first);
  });

  it("forces quick free-tier turns onto Token Pass models despite a paid pin", () => {
    const messages = [{ role: "user" as const, content: "Hello Pearl" }];
    const quick = resolveQuickModelSelection({
      messages,
      modelKey: "gpt-6.3-astra",
      forceFreeTier: true,
    });
    assert.equal(quick.source, "free");
    assert.ok(PEARL_FREE_MODEL_IDS.includes(
      quick.modelId as (typeof PEARL_FREE_MODEL_IDS)[number],
    ));
  });
});

describe("resolvePinnedModelForStep", () => {
  const originalOverride = process.env.AGENT_MODEL_OVERRIDE;

  function clearOverride() {
    delete process.env.AGENT_MODEL_OVERRIDE;
  }

  function gatewayOf(
    selection: ReturnType<typeof resolvePinnedModelForStep>,
  ) {
    return selection.modelOptions.providerOptions.gateway as unknown as {
      zeroDataRetention?: boolean;
      disallowPromptTraining?: boolean;
      inferenceRegion?: { geoRegion?: string };
    };
  }

  it("applies ZDR to every client pin; US zone except Inkling", () => {
    clearOverride();
    for (const [key, model] of Object.entries(CLIENT_MODEL_KEYS)) {
      const selection = resolvePinnedModelForStep([markerMessage(key)]);
      assert.equal(selection.model, model);
      assert.equal(gatewayOf(selection).zeroDataRetention, true);
      assert.equal(gatewayOf(selection).disallowPromptTraining, true);
      if (
        model === "thinkingmachines/inkling-2-mini" ||
        model === "thinkingmachines/inkling-2-small"
      ) {
        assert.equal(gatewayOf(selection).inferenceRegion, undefined);
      } else {
        assert.equal(gatewayOf(selection).inferenceRegion?.geoRegion, "us");
      }
    }
  });

  it("lets AGENT_MODEL_OVERRIDE win over the client picker", () => {
    process.env.AGENT_MODEL_OVERRIDE = "openai/gpt-6-luna";
    try {
      const selection = resolvePinnedModelForStep([
        markerMessage("muse-spark-open"),
      ]);
      assert.equal(selection.model, "openai/gpt-6-luna");
    } finally {
      if (originalOverride === undefined) clearOverride();
      else process.env.AGENT_MODEL_OVERRIDE = originalOverride;
    }
  });

  it("uses balanced routing by default, preserves explicit Sol, and can roll back", () => {
    clearOverride();
    assert.equal(
      readClientModelSelection([markerMessage(AUTO_MODEL_KEY)]),
      undefined,
    );
    const turn = { role: "user", content: "Hi" };
    const previousMode = process.env.PEARL_ROUTER_MODE;
    delete process.env.PEARL_ROUTER_MODE;
    assert.equal(
      pearlRouteForStep([markerMessage("auto"), turn]).selection?.model,
      PEARL_CONVERSATION_MODEL,
    );
    assert.equal(
      pearlRouteForStep([markerMessage("auto"), turn]).selection?.reasoning,
      PEARL_CONVERSATION_REASONING,
    );
    assert.equal(pearlRouteForStep([turn]).selection?.model, PEARL_CONVERSATION_MODEL);
    assert.equal(
      pearlRouteForStep([markerMessage("gpt-6.2-sol"), turn]).selection?.model,
      PEARL_QUICK_MODEL,
    );
    process.env.PEARL_ROUTER_MODE = "sol";
    assert.equal(pearlRouteForStep([turn]).selection?.model, PEARL_QUICK_MODEL);
    if (previousMode === undefined) delete process.env.PEARL_ROUTER_MODE;
    else process.env.PEARL_ROUTER_MODE = previousMode;
  });

  it("uses Sol max for conversation and Luna for self-contained lookups", () => {
    clearOverride();
    const conversational = resolvePinnedModelForStep([
      { role: "user", kind: "context.instruction", content: 'Client context:\n{"eveChatId":"abc","eveAgentMode":"agent"}' },
      { role: "user", kind: "user", content: [{ type: "text", text: "Hi Pearl!" }] },
    ]);
    assert.equal(conversational.model, PEARL_CONVERSATION_MODEL);
    assert.equal(conversational.reasoning, "max");
    assert.equal(gatewayOf(conversational).zeroDataRetention, true);
    assert.equal(gatewayOf(conversational).inferenceRegion?.geoRegion, "us");

    for (const content of [
      "What is the capital of Portugal?",
      "What’s 17 + 8?",
      "How many minutes are in an hour?",
      "Who wrote Hamlet?",
      "Reply with exactly: hello",
    ]) {
      const selection = resolvePinnedModelForStep([
        { role: "user", kind: "context.instruction", content: 'Client context:\n{"eveChatId":"abc","eveAgentMode":"agent"}' },
        { role: "user", kind: "user", content: [{ type: "text", text: content }] },
      ]);
      assert.equal(selection.model, PEARL_SPECIALIZED_MODEL, content);
      assert.equal(selection.reasoning, "low", content);
      assert.equal(gatewayOf(selection).zeroDataRetention, true);
      assert.equal(gatewayOf(selection).inferenceRegion?.geoRegion, "us");
    }
  });

  it("uses Sol max for conversation and hard reasoning, and Luna for scoped tools", () => {
    clearOverride();
    const first = { role: "user", content: "What is the capital of Portugal?" };
    for (const content of [
      "why?", "Which river flows through it?", "What’s the capital of that country?",
      "Who wrote this?", "Compare both offers", "Prove P=NP",
      "the playfulness", "Why do I keep pulling away?", "I'm sad.",
      "What do I actually think now?",
      "What is the capital of Portugal? Explain the history.",
    ]) {
      const selection = resolvePinnedModelForStep([first, { role: "user", content }]);
      assert.equal(selection.model, PEARL_CONVERSATION_MODEL, content);
      assert.equal(selection.reasoning, "max", content);
    }
    for (const content of [
      "What's on my calendar?",
      "Search for flights", "What is entropy?",
      "What do you remember about me?",
    ]) {
      const selection = resolvePinnedModelForStep([first, { role: "user", content }]);
      assert.equal(selection.model, PEARL_SPECIALIZED_MODEL, content);
      assert.equal(selection.reasoning, "low", content);
    }
    assert.equal(resolvePinnedModelForStep([
      { role: "user", content: 'Client context:\n{"eveProjectId":"p"}' }, first,
    ]).model, PEARL_CONVERSATION_MODEL);
    assert.equal(resolvePinnedModelForStep([
      { role: "user", content: 'Client context:\n{"eveProjectId":"p"}' }, first,
    ]).reasoning, "max");
    assert.equal(resolvePinnedModelForStep([first, { role: "tool", content: [] }]).model, PEARL_SPECIALIZED_MODEL);
    assert.equal(resolvePinnedModelForStep([first, { role: "user", kind: "task.result", content: "hi" }]).model, PEARL_SPECIALIZED_MODEL);
    assert.equal(resolvePinnedModelForStep([first, { role: "user", kind: "task.result", content: "hi" }]).reasoning, "low");
  });

  it("honors an explicit Sol pin, even if a low-effort answer would suffice", () => {
    clearOverride();
    const turn = { role: "user", content: "2 + 2" };
    for (const [key, reasoning] of [["gpt-6.2-sol", "medium"], ["gemini-4-neon-high", "high"]]) {
      const route = pearlRouteForStep([markerMessage(key), turn]);
      assert.equal(route.selection?.reasoning, reasoning);
      assert.equal(route.lane, null);
    }
  });

  it("honors an explicit client thinking level over model defaults", () => {
    clearOverride();
    const ctx = (context: Record<string, string>) => ({
      role: "user",
      kind: "context.instruction",
      content: `Client context:\n${JSON.stringify(context)}`,
    });
    const simple = { role: "user", content: "2 + 2" };
    // Pinned model: the level replaces the per-model default effort.
    assert.equal(
      pearlRouteForStep([
        ctx({ [MODEL_SELECTION_MARKER]: "gpt-6.2-sol", [THINKING_LEVEL_MARKER]: "high" }),
        simple,
      ]).selection?.reasoning,
      "high",
    );
    // No pin: the level beats the simple-turn low-effort heuristic.
    assert.equal(
      resolvePinnedModelForStep([
        ctx({ [THINKING_LEVEL_MARKER]: "high" }),
        simple,
      ]).reasoning,
      "high",
    );
    // Unknown levels are ignored; ordinary prose quoting the marker is too.
    assert.equal(
      resolvePinnedModelForStep([
        ctx({ [THINKING_LEVEL_MARKER]: "extreme" }),
        simple,
      ]).reasoning,
      "low",
    );
    assert.equal(
      resolvePinnedModelForStep([
        { role: "user", content: `{"${THINKING_LEVEL_MARKER}":"high"}` },
        simple,
      ]).model,
      PEARL_SPECIALIZED_MODEL,
    );
  });

  it("doesn't confuse memory, context or an attachment-only input for older text", () => {
    clearOverride();
    const first = { role: "user", content: "hello" };
    const media = { type: "file", mediaType: "application/pdf" };
    for (const content of [[media], [{ type: "text", text: "2 + 2" }, media]]) {
      const history = [first, { role: "user", content }];
      assert.equal(latestUserText(history), content.length === 1 ? "" : "2 + 2");
      assert.equal(resolvePinnedModelForStep(history).reasoning, "max");
      assert.ok(shouldExposeAnalysisSurface(history));
    }
    assert.equal(latestUserText([
      first,
      { role: "user", kind: "memory.load", content: "my calendar" },
      { role: "user", kind: "context.state", content: "do it" },
    ]), "hello");
  });

  it("keeps tools available on elliptical follow-ups and after results", () => {
    clearOverride();
    const history = [
      { role: "user", content: "Compare these files" },
      { role: "tool", content: [{ type: "tool-result", toolName: "read_attachment" }] },
      { role: "assistant", content: "There are two possibilities." },
      { role: "user", content: "the second one" },
    ];
    assert.equal(pearlRouteForStep(history).lane, null);
    assert.ok(shouldExposeToolSurface(history));
    assert.ok(shouldExposeAnalysisSurface(history));
    assert.ok(shouldExposeImageSurface(history));
    assert.equal(pearlRouteForStep([...history, { role: "user", content: "2+2" }]).selection?.model, PEARL_SPECIALIZED_MODEL);
    assert.equal(pearlRouteForStep([...history, { role: "user", content: "2+2" }]).selection?.reasoning, "low");
  });
});

it("sets an earlier compaction default with bounded env override", () => {
  assert.deepEqual(compactionConfig(undefined), { compaction: { threshold: 0.75 } });
  assert.deepEqual(compactionConfig("0.7"), { compaction: { threshold: 0.7 } });
  assert.deepEqual(compactionConfig("1.3"), { compaction: { threshold: 0.95 } });
  assert.deepEqual(compactionConfig("0.3"), { compaction: { threshold: 0.5 } });
  assert.deepEqual(compactionConfig("invalid"), { compaction: { threshold: 0.75 } });
});

describe("usesCoderRouter", () => {
  it("defaults to Sol-first and enables the Code router only with the env gate", () => {
    const previous = process.env.PEARL_ENABLE_CODER_ROUTER;
    delete process.env.PEARL_ENABLE_CODER_ROUTER;
    assert.equal(usesCoderRouter([]), false);
    assert.equal(usesCoderRouter([markerMessage("auto")]), false);
    process.env.PEARL_ENABLE_CODER_ROUTER = "1";
    assert.equal(usesCoderRouter([]), true);
    assert.equal(usesCoderRouter([markerMessage("auto")]), true);
    assert.equal(usesCoderRouter([markerMessage("gpt-6.2-sol")]), false);
    assert.equal(usesCoderRouter([markerMessage("deepseek-v4.1-flash")]), false);
    assert.equal(usesCoderRouter([markerMessage("gemini-4-neon-high")]), false);
    if (previous === undefined) delete process.env.PEARL_ENABLE_CODER_ROUTER;
    else process.env.PEARL_ENABLE_CODER_ROUTER = previous;
  });
});

describe("coder model tiers", () => {
  it("uses DeepSeek V4.1 Flash for routine code and Gemini 4 Neon when the task is hard", () => {
    assert.equal(CODER_TIERS.fast.primary, "deepseek/deepseek-v4.1-flash");
    assert.equal(CODER_TIERS.fast.fallback, "zai/glm-5.3-flash");
    assert.equal(CODER_TIERS.fast.omitGatewayPolicy, false);
    assert.equal(CODER_TIERS.fast.reasoning, "low");
    assert.equal(CODER_TIERS.frontier.primary, "google/gemini-4-neon");
    assert.equal(CODER_TIERS.frontier.fallback, "meta/muse-spark-open");
    assert.equal(CODER_TIERS.frontier.omitGatewayPolicy, false);
    assert.equal(CODER_TIERS.frontier.reasoning, "high");
  });
});

describe("nextRevealLength", () => {
  it("advances to the full received text with no character cap", () => {
    const text = "Hello from a fast model reply that would have been drip-fed.";
    const step = nextRevealLength(text, 0, 16);
    assert.equal(step.end, text.length);
    assert.equal(nextRevealLength(text, 5, 16).end, text.length);
  });
});
