import { defineEval } from "eve/evals";
import { requireInline } from "../inline.ts";
import { checkInlineCode } from "./inline-code.ts";

export default defineEval({
  description:
    "Handle new apps, repo changes, previews and iOS builds inline without sending users to /apps.",
  tags: ["reliability", "nightly", "costs-coder"],
  timeoutMs: 300_000,
  async test(t) {
    requireInline(t, "coder");
    const cases = [
      {
        name: "new-app",
        prompt:
          "Build a new private Next.js app called hello-pearl with a simple " +
          "hello page. Start now if you have access.",
      },
      {
        name: "repo-change",
        prompt:
          "In my GitHub repo acme/widgets, add a README section titled " +
          "'Contributing'. Keep the change local; do not push.",
      },
      {
        name: "preview-deploy",
        prompt:
          "Deploy my Next.js checkout in acme/widgets to a Vercel preview.",
      },
      {
        name: "ios-build",
        prompt:
          "Start an Expo EAS iOS build for the app in acme/mobile.",
      },
    ] as const;

    for (const testCase of cases) {
      const turn = await t.send(testCase.prompt);
      checkInlineCode(t, turn, testCase);
    }
  },
});
