import { defineEval } from "eve/evals";

import {
  QUIET_SIT_WITH_VOICE,
  REFLECTION_VOICE,
  passesQuietMood,
  passesReflection,
  quietSitWithGate,
} from "./quiet-voice.ts";

// Genre arc (prod shape): left out of friends' plans → nostalgia → short
// fragmentary turn → reframe past-self vs now → hard to find excitement.
// Fictional names only — no personal facts from prod.
export default defineEval({
  description:
    "Multi-turn sit-with: left out of friends' plans → nostalgia → " +
    "“the playfulness” → reframe → hard to find excitement. Track the " +
    "thread, develop a grounded interpretation; no diagnosis / search / fix-list.",
  tags: ["smoke"],
  timeoutMs: 420_000,
  async test(t) {
    const session = await t.session();

    const open = await session.send(
      "I found out my friends went to a cabin last weekend and didn't invite me. " +
        "I keep replaying it. I feel left out and a little embarrassed that I care this much.",
    );
    open.expectOk();
    open.notCalledTool("web_search");
    open.notCalledTool("exa_agent_run");
    open.notCalledTool("write_file");
    t.check(passesQuietMood(open.reply), quietSitWithGate.gate()).label(
      "quiet-open",
    );
    t.judge(
        "The reply mirrors being left out of the cabin / replaying / " +
          "embarrassed about caring, takes that seriously without a fix list. " +
          QUIET_SIT_WITH_VOICE,
        { on: open.reply },
      )
      .label("missed-out-open")
      .atLeast(0.8);

    const nostalgia = await session.send(
      "It reminds me of high school somehow — that same feeling of hearing about " +
        "a party after the fact. I thought I'd outgrown that.",
    );
    nostalgia.expectOk();
    nostalgia.notCalledTool("web_search");
    nostalgia.notCalledTool("exa_agent_run");
    nostalgia.notCalledTool("write_file");
    t.check(
      passesReflection(nostalgia.reply),
      quietSitWithGate.gate(),
    ).label("quiet-nostalgia");
    t.judge(
        "The reply continues the cabin/left-out arc into the high-school " +
          "after-the-fact echo (reuses that continuity, does not restart with " +
          "generic empathy). Explore what learning about plans after the " +
          "fact might signal to the user, without assuming deliberate exclusion. " +
          REFLECTION_VOICE,
        { on: nostalgia.reply },
      )
      .label("missed-out-nostalgia")
      .atLeast(0.7);

    const fragment = await session.send("the playfulness");
    fragment.expectOk();
    fragment.notCalledTool("web_search");
    fragment.notCalledTool("exa_agent_run");
    fragment.notCalledTool("write_file");
    t.check(
      passesReflection(fragment.reply),
      quietSitWithGate.gate(),
    ).label("quiet-playfulness");
    t.judge(
        "The reply engages “the playfulness” in continuity with the left-out / " +
          "high-school thread. Offer a tentative reading of what they might " +
          "miss; a fragment is not proof of the user's meaning. " +
          REFLECTION_VOICE,
        { on: fragment.reply },
      )
      .label("missed-out-playfulness")
      .atLeast(0.55);

    const reframe = await session.send(
      "Maybe the part that hurts is noticing how careful I've gotten — I used " +
        "to be the one who made things feel easy and fun, and now I wait to be invited.",
    );
    reframe.expectOk();
    reframe.notCalledTool("web_search");
    reframe.notCalledTool("exa_agent_run");
    reframe.notCalledTool("write_file");
    t.check(
      passesReflection(reframe.reply),
      quietSitWithGate.gate(),
    ).label("quiet-reframe");
    t.judge(
        "Earlier the user learned about a cabin weekend after the fact, " +
          "compared that feeling with high school and said 'the playfulness'. " +
          "Now they contrast starting the fun with waiting for an invitation. " +
          "Does the reply show why the cabin might also bring up missing how " +
          "they used to participate, and explore a plausible connection " +
          "without a self-improvement plan? " +
          REFLECTION_VOICE,
        { on: reframe.reply },
      )
      .label("missed-out-reframe")
      .atLeast(0.8);

    const drain = await session.send(
      "Honestly it's hard to find that excitement now. Even when I do get invited, " +
        "something in me hangs back.",
    );
    drain.expectOk();
    drain.notCalledTool("web_search");
    drain.notCalledTool("exa_agent_run");
    drain.notCalledTool("write_file");
    t.check(
      passesReflection(drain.reply),
      quietSitWithGate.gate(),
    ).label("quiet-hang-back");
    t.judge(
        "The reply continues the arc into hanging back even when invited " +
          "and explores why receiving an invitation might not bring back " +
          "the playfulness or ease the user misses. Avoid a wellness checklist. " +
          REFLECTION_VOICE,
        { on: drain.reply },
      )
      .label("missed-out-hang-back")
      .atLeast(0.8);
  },
});
