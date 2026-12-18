import { defineTool } from "eve/tools";
import { z } from "zod";

import { requireCoderUserId } from "@/lib/coder/principal";
import { checkShipAccess } from "@/lib/coder/ship-access";

/**
 * Preflight before coding or pushing. Verifies the signed-in user's Connect
 * grants can push to owner/repo and reach Vercel. When the grant is short,
 * returns an authorize URL — do not clone or edit until status is ok.
 */
export default defineTool({
  description:
    "Verify the signed-in GitHub grant can ship to owner/repo. Vercel is " +
    "checked unless checkVercel is false. Expo is checked only when " +
    "checkExpo is true. When status is blocked, return the authorizeUrl or " +
    "manageUrl and stop. After ok, use repo_push and repo_draft_pr.",
  inputSchema: z.object({
    owner: z.string().min(1).describe("GitHub owner (user or organization)."),
    repo: z.string().min(1).describe("Repository name."),
    checkVercel: z
      .boolean()
      .nullish()
      .describe(
        "When false, only check GitHub (PR-only tasks). Default true.",
      ),
    checkExpo: z
      .boolean()
      .nullish()
      .describe("When true, also verify the Expo connection. Default false."),
  }),
  async execute(input, ctx) {
    const auth = requireCoderUserId(ctx.session.auth.current);
    if ("error" in auth) return { status: "error", error: auth.error };

    const result = await checkShipAccess({
      userId: auth.userId,
      owner: input.owner,
      repo: input.repo,
      checkVercel: input.checkVercel ?? true,
      checkExpo: input.checkExpo ?? false,
    });

    return {
      status: result.status,
      github: result.github,
      vercel: result.vercel,
      expo: result.expo,
      nextStep: result.nextStep,
      owner: input.owner.trim(),
      repo: input.repo.trim(),
    };
  },
});
