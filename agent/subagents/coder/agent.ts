import { defineAgent, defineDynamic } from "eve";
import { children } from "eve/events";

import { latestUserTextFromMessages } from "../../lib/lane-tools.ts";
import { workProfile } from "../../lib/work-mode.ts";
import { readTurnClientIntent } from "../../lib/turn-context.ts";
import { resolveCoderModel } from "./model-router.ts";

/**
 * Isolated/background coding and continuation of earlier child tasks.
 *
 * Own sandbox (Vercel) with eve-code + eve-git extensions. Creates/edits
 * GitHub repos, opens draft PRs, deploys to the user's Vercel account, and
 * submits iOS builds through Expo EAS. Omitted in Plan mode so planning
 * cannot mutate code.
 *
 * Model is chosen when the subagent is selected (Flint by default, Ergo when
 * hard or after failures) via AI Gateway — see model-router.ts. eve requires
 * dynamic subagents to return a static model; per-call nesting of
 * defineModelDynamic is rejected with REACTION_FAILED.
 */
const CODER_DESCRIPTION =
  "Isolated GitHub, Expo, Vercel, Neon or Better Stack task. Use for independent " +
  "background work or when inline Code is disabled. Pass repo, goal and constraints; resume by taskId.";

export default defineDynamic(async (ctx) => {
  const messages = await ctx.messages();
  if (readTurnClientIntent(messages).mode === "plan") {
    return null;
  }
  // The child model resolver can call the gateway. Never pay that cost
  // just to advertise the tool on unrelated turns.
  const profile = workProfile.get();
  const fallback = profile?.mode === "coder" && !profile.inline;
  const separate = /\b(?:in (?:the )?background|background (?:agent|task|job)|in parallel|independently|separate (?:agent|task)|fresh review)\b/i
    .test(latestUserTextFromMessages(messages));
  if (!fallback && !separate && !children(ctx.view).some(child => child.name === "coder")) {
    return null;
  }

  // Do not set `experimental` or a nested defineModelDynamic here: dynamic
  // subagent resolvers can only return a static-model defineAgent (or null).
  const selection = await resolveCoderModel(ctx);
  return defineAgent({
    description: CODER_DESCRIPTION,
    model: selection.model,
    modelOptions: selection.modelOptions,
  });
});
