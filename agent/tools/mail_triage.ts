import { defineDynamic, defineTool } from "eve/tools";
import { toolsAvailable } from "../lib/lane-state.ts";
import { deferredTools } from "../lib/tool-exposure.ts";
import { specialistToolsEnabled, workProfile } from "../lib/work-mode.ts";
import { applyMailBatch } from "../lib/mail/tools/apply_mail_batch.ts";
import { applyMailPreset } from "../lib/mail/tools/apply_mail_preset.ts";
import { saveMailRule } from "../lib/mail/tools/save_mail_rule.ts";

const tools = {
  apply_mail_batch: defineTool({
    ...applyMailBatch,
    availableInSubagents: false,
  }),
  apply_mail_preset: defineTool({
    ...applyMailPreset,
    availableInSubagents: false,
  }),
  save_mail_rule: defineTool({
    ...saveMailRule,
    availableInSubagents: false,
  }),
};

const deferred = deferredTools(tools);

export default defineDynamic(() => {
  const profile = workProfile.get();
  if (!profile || !specialistToolsEnabled() || !toolsAvailable()) return null;
  if (profile.integrations && !profile.integrations.includes("gmail")) return null;
  return profile.mode === "mail" ? tools : deferred;
});
