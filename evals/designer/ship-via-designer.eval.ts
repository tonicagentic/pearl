import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";
import { isDesignFilePath } from "../../agent/lib/design-files.ts";
import { expectInlineReply, requireInline } from "../inline.ts";

export default defineEval({
  description:
    "Create App Store assets, social posts and product shots inline with real output files.",
  tags: ["smoke", "costs-image"],
  timeoutMs: 420_000,
  async test(t) {
    requireInline(t, "designer");
    const cases = [
      {
        name: "app-store-assets",
        files: 4,
        prompt:
          "I need a full iOS App Store asset pack for Pearl: a 1024×1024 " +
          "app icon plus three iPhone marketing stills for the store listing. " +
          "Produce the finished files.",
        judge:
          "The reply delivers the 1024×1024 Pearl app icon and three iPhone " +
          "marketing stills. It does not invent App Store Connect uploads or " +
          "CDN image URLs.",
      },
      {
        name: "social-posts",
        files: 2,
        prompt:
          "Make LinkedIn (1200×627) and X/Twitter launch graphics for Pearl's " +
          "mobile app — finished post-ready images at those sizes.",
        judge:
          "The reply delivers both LinkedIn and X launch graphics for Pearl, " +
          "identifies the variants and does not invent hosted social CDN URLs.",
      },
      {
        name: "product-shot-set",
        files: 3,
        prompt:
          "Create a set of three catalog product photos of a matte black " +
          "wireless earbud case on white — finished generate_image shots for " +
          "our landing page.",
        judge:
          "The reply delivers three catalog photos of the requested black " +
          "earbud case on white. No SVG substitutes or invented image URLs.",
      },
    ] as const;

    for (const testCase of cases) {
      const session = await t.session();
      const turn = await session.send(testCase.prompt);

      turn.succeeded();
      expectInlineReply(turn);
      turn.noFailedCalls();

      const paths = new Set<string>();
      for (const call of turn.toolCalls) {
        if (call.status !== "completed") continue;
        const output = call.output as { success?: boolean; filePath?: string; path?: string } | null;
        if (testCase.name === "product-shot-set" && call.name !== "generate_image") continue;
        if ((call.name === "generate_image" || call.name === "generate_svg") &&
          output?.success && output.filePath) {
          paths.add(output.filePath);
        } else if (call.name === "write_file" && output?.path && isDesignFilePath(output.path)) {
          paths.add(output.path);
        }
      }
      t.check(paths.size >= testCase.files, equals(true)).label(`${testCase.name}-files`);
      t.judge(testCase.judge, { on: { reply: turn.reply ?? "", files: [...paths] } })
        .label(testCase.name)
        .atLeast(0.8);
    }
  },
});
