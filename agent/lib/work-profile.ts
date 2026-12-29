import type { AgentIntegrationId } from "@/lib/custom-agents/integrations";
import { isFollowUpQuestion } from "../../lib/chat/turn-stop.ts";
import type { WorkMode } from "../../lib/work-mode.ts";
import type { PearlLane } from "../../lib/pearl-lane.ts";
import type { MacGrant } from "../../lib/mac-bridge/contract.ts";

export type WorkProfile = {
  turnId: string;
  fileTurnId?: string;
  userId: string | null;
  mode: WorkMode;
  inline: boolean;
  plan: boolean;
  external: boolean;
  instructions: string;
  integrations: readonly AgentIntegrationId[] | null;
  macGrant?: MacGrant;
  macAccessEnded?: boolean;
};

/** Specialist modes run in this session. There is no child-agent fallback. */
export function inlineEnabled(mode: WorkMode, rollout = process.env.PEARL_INLINE_MODES) {
  void rollout;
  return mode !== "auto";
}

// Explicit actions beat incidental nouns ("build an inbox app", "design a
// logo for my repo"). A provider or repository name alone is not a Code task.
const codingAction = /\b(?:implement|debug|refactor|compile|deploy|patch|codebase|fix (?:the |this )?(?:bug|build|tests?|login|auth(?:entication)?|crash)|run (?:the )?tests?|eas (?:ios |android )?(?:build|update)|ota(?: update)?|over[- ]the[- ]air|(?:write|edit|change|ship) (?:the |some )?code|(?:build|create|ship|code) .{0,48}\b(?:app|site|website|dashboard|component|api|landing page|update))\b/i;
const shippingAction = /\b(?:pull requests?|(?:make|open|draft) (?:a |the )?(?:draft )?prs?\b|\bci\b|github actions|merge (?:that|it|this|the))\b/i;
const repoTarget = /\b(?:repos?|repositor(?:y|ies)|pull request|github|expo|vercel|better stack|neon postgres)\b/i;
const repoAction = /\b(?:add|edit|modify|update|change|remove|test|build|ship|push|merge|fix|investigate|checkout|check out|clone|open a pr)\b/i;
const visualAsset = /\b(?:logo|branding|mockups?|illustrat(?:e|ion)|posters?|icons?|diagrams?|svg|graphics?|art direction|product (?:photos?|shots?)|app store (?:assets?|screenshots?|stills?)|(?:generate|draw|design|make|create) .{0,35}\b(?:images?|pictures?|assets?|social posts?|flyer|banner))\b/i;
const prospecting = /\b(?:prospect(?:s|ing)?|lead (?:list|gen)|list of .{0,35}\b(?:leads|companies)|(?:market|company) (?:research|discovery|mapping|deep dive)|as a company|who (?:could|can|should) i sell|(?:target|company|outbound) list|ICP)\b/i;
const researchAction = /\b(?:research|compare|investigate options|fact[- ]check|(?:find|gather|collect) (?:sources|evidence|(?:real|verified|verifiable|published|citable|real-world) (?:examples|cases|studies|data)))\b/gi;
const declinedResearch = /\b(?:do not|don['’]t|no|without|skip|avoid|never)\s+(?:any\s+)?$/i;
const continuation = /^(?:(?:now|then|please|ok|okay|could you|can you|would you)[, ]+)*(?:yes|no|again|continue|do (?:it|that)|go ahead|try again|the (?:first|second|last) one|(?:make|change|update|use|edit|send|show|open|apply|remove|add|fix|keep|redo) (?:it|that|this|those|them|the|these)|also|instead|and|what about)\b/i;

// Classify the latest real user request, never tool output or retrieved files.
export function selectWorkMode(pin: WorkMode, text: string, previous: WorkMode): WorkMode {
  if (pin !== "auto") return pin;
  if (/\b(?:build|ship) (?:it|that|this)\b/i.test(text)) return "coder";
  if (/\b(?:design|draw|generate|create|make)\b/i.test(text) && visualAsset.test(text) &&
      !/\b(?:implement|debug|deploy|refactor)\b/i.test(text)) return "designer";
  if ((codingAction.test(text) || shippingAction.test(text)) &&
      !/^(?:research|compare|how (?:do|can|would) i)\b/i.test(text)) return "coder";
  if (/\b(catch me up|what did i miss|(?:daily|morning|evening|news|weekly) (?:digest|brief(?:ing)?|roundup)|what['’]s new|on (?:twitter|x)\b)/i.test(text)) return "updates";
  if (prospecting.test(text)) return "list-builder";
  if (/\b(inbox|gmail|mailboxes?|my e-?mails?|unread|triage (?:my )?mail|archive (?:those|these)|mail rule|emailbatch)\b/i.test(text)) return "mail";
  // Ignore "don't research yet" without suppressing a separate positive ask.
  for (const action of text.matchAll(researchAction)) {
    if (!declinedResearch.test(text.slice(0, action.index))) return "researcher";
  }
  if (repoTarget.test(text) && repoAction.test(text)) return "coder";
  if (visualAsset.test(text)) return "designer";
  if (continuation.test(text) || isFollowUpQuestion(text)) return previous;
  return "auto";
}

export function profileLane(mode: WorkMode, fallback: PearlLane | null): PearlLane | null {
  switch (mode) {
    case "researcher":
    case "list-builder":
      return "analysis";
    case "coder":
    case "mail":
    case "updates":
      return "tools";
    case "designer":
      return null; // image, vector, rendering and artifact tools
    default:
      return fallback;
  }
}
