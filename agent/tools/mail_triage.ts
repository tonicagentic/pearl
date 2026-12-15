import { defineDynamic, defineTool } from "eve/tools";
import { workProfile } from "../lib/work-mode.ts";
import { applyMailBatch } from "../subagents/mail/tools/apply_mail_batch.ts";
import { saveMailRule } from "../subagents/mail/tools/save_mail_rule.ts";

const tools = {
  apply_mail_batch: defineTool({
    ...applyMailBatch,
    availableInSubagents: false,
  }),
  save_mail_rule: defineTool({
    ...saveMailRule,
    availableInSubagents: false,
  }),
};

export default defineDynamic(() => {
  const profile = workProfile.get();
  if (!profile?.inline || profile.mode !== "mail" || profile.plan) return null;
  return !profile.integrations || profile.integrations.includes("gmail") ? tools : null;
});
