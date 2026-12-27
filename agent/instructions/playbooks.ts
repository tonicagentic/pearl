import { defineDynamic, defineInstructions } from "eve/instructions";
import { currentToolNames, latestUserTextFromMessages } from "../lib/lane-tools.ts";
import { currentPearlLane } from "../lib/lane-state.ts";
import {
  currentTurnBudget,
  turnBudgetStatus,
} from "../lib/turn-budget.ts";
import { workProfile } from "../lib/work-mode.ts";
import { specialistGuidance, usesCodeTools } from "./lib/specialist-guidance.ts";
import type { WorkMode } from "@/lib/work-mode";
import playbooks from "./lib/playbooks.md?raw";
import design from "./lib/design.md?raw";
import cards from "./lib/generative-ui.md?raw";
import gtm from "./lib/gtm.md?raw";

// Parse bundled markdown once. Keep sections in stable order for prefix caching.
const sections = new Map(playbooks.trim().split(/\n(?=# )/).map((section) =>
  [section.slice(2, section.indexOf("\n")), section.trim()] as const));
const cardSections = cards.trim().split(/\n(?=## )/);
const [baseCard = ""] = cardSections;
const gmailCard =
  cardSections.find((section) => section.startsWith("## Gmail")) ?? "";
const encyclopediaCard =
  cardSections.find((section) => section.startsWith("## Encyclopedia")) ?? "";
const illustratedCard =
  cardSections.find((section) => section.startsWith("## Illustrated answers")) ?? "";
const deploymentCard =
  cardSections.find((section) =>
    section.startsWith("## Vercel / GitHub / Neon"),
  ) ?? "";

export function relevantGuides(text: string, tools: readonly string[], mode: WorkMode) {
  const result: string[] = [];
  if (mode !== "coder" && usesCodeTools(tools)) result.push(`# Code work\n\n${specialistGuidance.coder}`);
  const cues = `${text} ${tools.join(" ").replaceAll("_", " ")}`;
  const add = (name: string, relevant: boolean) => {
    const section = relevant && sections.get(name);
    if (section) result.push(section);
  };
  const mail = tools.some(name => name.includes("gmail")) || /\b(?:EmailList|EmailBatch|EmailMessage)\b/i.test(text);
  const devops = tools.some(name => /(?:vercel|github|neon)/.test(name));
  const shopping = tools.includes("search_shopping") ||
    /\b(?:shop(?:ping)?|buy|where can i buy|in stock|product offers?)\b/i.test(cues);
  const goals = /\b(?:goals?|working toward|add update|goaldefinition)\b/i.test(cues);
  // These are cues for showing the guide, not instructions to search. The
  // guide uses conversation context to distinguish a public subject from a
  // private person, abstract explainer, or an unrelated photo request.
  const narrowFact =
    /^(?:what|where)(?:\s+is|['’]s)\s+(?:the\s+)?(?:weather|forecast|time|date|temperature|price|exchange rate|capital|currency)\b/i.test(text.trim());
  const encyclopedia =
    (!narrowFact &&
      /\b(?:who\s+was|(?:who|what|where)(?:\s+is|['’]s)|what\s+was|tell\s+me\s+about|encyclop(?:a?e|æ)dia|biography|(?:looks?|looked)\s+like|(?:photos?|pictures?)\s+of)\b/iu.test(text)) ||
    /\b(?:show|let)\s+me\s+(?:(?:see|a\s+(?:photo|picture)\s+of)\s+)?(?:him|her|them|it)\b/i.test(text);
  const illustrated =
    /\b(?:illustrated|gallery|photos|pictures|posters|filmography|discography|visual guide|photo strip|album covers)\b/i.test(text) ||
    /\b(?:show|recommend|best|top|list)\b.*\b(?:films|movies|albums|works|landmarks|attractions)\b/i.test(text);
  const list = mode === "list-builder";
  add("Open loops", /\b(?:issues?|open loops?|needs (?:my )?attention|unresolved)\b/i.test(cues));
  add("Wiki", /\b(?:wiki|configured?|setup|how (?:do|did) (?:i|we))\b/i.test(cues));
  add("Routines", /\b(?:responsibilit(?:y|ies)|routines?|prescriptions?|packing|airport|taxes|forget(?:ting)?|forgot|checklist|renew)\b/i.test(cues));
  add("Projects and plans", /\b(?:projects?|plans?|where am i across)\b/i.test(cues));
  add("Goals", goals);
  add("Vercel", /\bvercel\b/i.test(cues));
  add("Card actions", /\b(?:EmailDraft|EmailBatch|EmailMessage|CreateEvent|GoalDefinition)\b/i.test(cues));
  add("Finances", /\b(?:spend(?:ing)?|spent|finance[s]?|balances?|transactions?|banks?|taxes|subscriptions?)\b/i.test(cues));
  add("Web search and research", list || mode === "researcher" || /\b(?:web search|web fetch|exa agent|search x|current|latest|news|flights?|hotels?|shopping|sources?|citations?|open now)\b/i.test(cues));
  add("Writing", /\b(?:draft|write|rewrite|revise|article|essay|copyedit|blog|newsletter|lint against style)\b/i.test(cues) && mode !== "coder");
  add("Feed (Action Cards & Panels)", /\b(?:feed|action cards?|panels?)\b/i.test(cues));
  add("Automations & scheduled monitors", /\b(?:automations?|recurring|every|schedule[ds]?|monitors?|remind)\b/i.test(cues));
  add("Wiki instructions (reusable workflows)", /\b(?:instructions?|workflows?|specialt(?:y|ies)|skills?|remember how)\b/i.test(cues));
  add("Live collaborative browser", /\b(?:browser|browse|saved sites?|open the page)\b/i.test(cues));
  if (mode === "designer" || /\b(?:generate image|generate svg|render design|mockups?|design|3d scene)\b/i.test(cues)) result.push(design);
  if (list || /\b(?:gtm|go.to.market|positioning|outreach|pipeline|prospecting|offers?|pricing|proposals?)\b/i.test(cues)) result.push(gtm);
  if (encyclopedia || illustrated || mail || devops || shopping || goals || list || mode === "updates" ||
      /\b(?:table|chart|compare|scoreboard|metrics?|shortlist|contract review)\b/i.test(text)) {
    result.push(baseCard);
    if (illustrated || encyclopedia) result.push(illustratedCard);
    if (encyclopedia) result.push(encyclopediaCard);
    if (mail && mode !== "updates") result.push(gmailCard);
    if (devops) result.push(deploymentCard);
  }
  return result.join("\n\n");
}

function turnBudgetInstruction(): string {
  try {
    const budget = turnBudgetStatus(currentTurnBudget(), currentPearlLane());
    return budget.synthesize
      ? "Turn budget: stop discovering or calling optional tools. Synthesize the best direct answer from evidence already gathered. If essential information is missing, ask one batched question containing every required field; do not ask serial follow-up questions."
      : "";
  } catch {
    // Unit tests can invoke the dynamic definition without an active eve
    // context. Runtime calls always have state; no instruction is needed here.
    return "";
  }
}

export default defineDynamic(async ctx => {
  const messages = await ctx.messages();
  const guides = relevantGuides(latestUserTextFromMessages(messages),
    currentToolNames(messages), workProfile.get()?.mode ?? "auto");
  const budgetInstruction = turnBudgetInstruction();
  const content = [guides, budgetInstruction].filter(Boolean).join("\n\n");
  return content ? defineInstructions({ role: "system", content }) : null;
});
