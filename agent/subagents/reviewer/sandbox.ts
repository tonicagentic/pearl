import { defineSandbox } from "eve/sandbox";

import { ChatSandbox } from "../../lib/chat-sandbox";

// Own sandbox so this subagent can keep managed skills. Sharing the parent
// sandbox is disallowed when the child declares skill files.
export const environment = ChatSandbox.environment({
  skillsRoot: "agent/subagents/reviewer/skills",
});

export default defineSandbox(async () => environment.open());
