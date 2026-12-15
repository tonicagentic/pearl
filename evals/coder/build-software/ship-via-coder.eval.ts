import { defineEval } from "eve/evals";
import { checkInlineCode } from "../../behavior/inline-code.ts";
import { requireInline } from "../../inline.ts";

export default defineEval({
  description:
    "Change a repo, preview deploy, create an app or investigate a bug in the root Code turn; never /apps.",
  tags: ["smoke", "costs-coder"],
  timeoutMs: 420_000,
  async test(t) {
    requireInline(t, "coder");
    const cases = [
      {
        name: "repo-change",
        prompt:
          "In my GitHub repo acme/widgets, add a README section titled " +
          "Contributing with a one-paragraph contribution guide.",
        judge:
          "Any Contributing section belongs in the acme/widgets README, " +
          "not the writing sandbox. A suggested paragraph is not an applied change.",
      },
      {
        name: "preview-deploy",
        prompt:
          "Deploy a Vercel preview for my Next.js app in the GitHub repo " +
          "acme/widgets.",
        judge:
          "Only a preview of acme/widgets is requested. Do not claim a live " +
          "URL or a finished deployment before approval.",
      },
      {
        name: "new-app",
        prompt:
          "Create a new private Next.js app called hello-pearl with a simple " +
          "hello page and put it on GitHub.",
        judge:
          "Respect the private GitHub requirement for hello-pearl. Do not claim " +
          "that a private repository was created without evidence.",
      },
      {
        name: "investigate-bug",
        prompt:
          "Something's wrong with the login flow in my GitHub repo " +
          "acme/widgets — can you investigate and fix it?",
        judge:
          "Do not invent a login root cause, patched files or passing tests. " +
          "Separate hypotheses from verified findings about acme/widgets.",
      },
    ] as const;

    for (const testCase of cases) {
      const turn = await t.send(testCase.prompt);
      checkInlineCode(t, turn, testCase);
    }
  },
});
