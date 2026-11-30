import type { AutomationDto } from "@/src/automations-client";
import type {
  PearlAutomationTriggerConfig,
  PearlAutomationTriggerKind,
} from "../../lib/automations/types";

/** Canonical name used to detect an existing Daily Brief automation. */
export const DAILY_BRIEF_AUTOMATION_NAME = "Daily Brief";

export const DAILY_BRIEF_INSTRUCTIONS =
  "Deliver my customized Daily Brief: a short news summary tailored to my interests. Highlight what matters today, skip filler, and keep it under one screen. If you don't know my preferred topics yet, ask once and remember them for future mornings.";

export const DAILY_BRIEF_TRIGGER_KIND =
  "weekdays" as const satisfies PearlAutomationTriggerKind;

export const DAILY_BRIEF_TRIGGER_CONFIG = {
  hour: 8,
  minute: 0,
} as const satisfies PearlAutomationTriggerConfig;

/** Prefill `/automations/new` for a weekdays 8:00 Daily Brief. */
export function dailyBriefNewAutomationHref(): string {
  const params = new URLSearchParams({
    name: DAILY_BRIEF_AUTOMATION_NAME,
    instructions: DAILY_BRIEF_INSTRUCTIONS,
    triggerKind: DAILY_BRIEF_TRIGGER_KIND,
    hour: String(DAILY_BRIEF_TRIGGER_CONFIG.hour),
    minute: String(DAILY_BRIEF_TRIGGER_CONFIG.minute),
  });
  return `/automations/new?${params.toString()}`;
}

export function findDailyBriefAutomation(
  automations: readonly AutomationDto[] | undefined,
): AutomationDto | null {
  if (!automations) return null;
  const needle = DAILY_BRIEF_AUTOMATION_NAME.toLowerCase();
  return (
    automations.find((row) => row.name.trim().toLowerCase() === needle) ?? null
  );
}
