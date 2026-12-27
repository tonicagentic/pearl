import { defineDynamic, defineInstructions } from "eve/instructions";
import { workProfile } from "../lib/work-mode.ts";
import { specialistGuidance as guidance } from "./lib/specialist-guidance.ts";

export default defineDynamic(() => {
  const profile = workProfile.get();
  if (!profile || profile.mode === "auto") return null;
  const { mode, plan, instructions } = profile;
  const direction = plan
    ? "Research and plan only. Plan mode takes priority over specialist preferences."
    : `Work directly in this conversation. ${guidance[mode]}`;
  return defineInstructions({ role: "system", content: [
    `# Pearl work mode: ${mode}`, direction,
    instructions && `User preferences for this mode:\n${instructions}`,
  ].filter(Boolean).join("\n\n") });
});
