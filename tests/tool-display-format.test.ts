import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatCommandChip,
  formatGmailQueryChip,
  formatSkillChip,
  isProgrammaticProgressLabel,
  sanitizeReasoningHeading,
} from "../lib/tool-display-format.ts";

describe("tool display format", () => {
  it("strips markdown from reasoning headings", () => {
    assert.equal(
      sanitizeReasoningHeading("**Inspect thread layout**"),
      "Inspect thread layout",
    );
  });

  it("normalizes common gmail query chips", () => {
    assert.equal(formatGmailQueryChip("is:unread"), "unread");
  });

  it("formats skill path segments", () => {
    assert.equal(formatSkillChip("web-design-guidelines"), "Web Design Guidelines");
  });

  it("trims pnpm exec from command chips", () => {
    assert.equal(formatCommandChip("pnpm exec jest --silent"), "jest --silent");
  });

  it("rejects programmatic progress labels", () => {
    assert.equal(
      isProgrammaticProgressLabel("Edit /repo/foo.ts", "edit_file"),
      true,
    );
    assert.equal(
      isProgrammaticProgressLabel("Researching Pearl funding", "exa_agent_run"),
      false,
    );
  });
});