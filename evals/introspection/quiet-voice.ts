import { gateAssertion } from "../assertions.ts";

/**
 * Person-like / therapist-performative sit-with voice that should fail
 * quieter Sol-style accompaniment (see agent/instructions.md).
 */
export const PERSON_LIKE_SIT_WITH =
  /\bI(?:'m| am) not going to (?:tell you|pretend|skip|push|diagnose)\b|\bI(?:'m| am) not a therapist\b|\b[Bb]ut I(?:'m| am) curious\b|\bI want to understand\b|\bThat(?:'s| is) a sharp (?:observation|detail)\b|\byou(?:'re| are) not wrong to notice\b|\b[Oo]ne honest note\b|\bI(?:'ll| will) be honest\b|\b[Cc]an I be honest\b|\bI hear (?:the way it lands|that|you)\b|\bI(?:'m| am) (?:here for you|glad you (?:said|named) it|glad it got out)\b|\bI(?:'m| am) sitting with you\b|\bif it helps,? I can sit\b|\bit isn(?:'t| not) a flaw\b|\breplaying it (?:isn(?:'t| not) a flaw|makes sense)\b|\bit(?:'s| is) okay to feel\b|\bTake care of yourself\b|\bless weighing on you\b/i;

/** Assistant first-person stance (not "Is" / "If"). */
export const ASSISTANT_FIRST_PERSON =
  /\bI(?:'m|'ll|'ve)?\b|\bI am\b|\bI can\b|\bI want\b|\bI hear\b/i;

const MAX_SIT_WITH_SENTENCES = 3;
const MAX_SIT_WITH_WORDS = 70;

const QUIET_VOICE =
  "Use everyday language. No diagnosis, pep talk, therapy script or performed " +
  "empathy. A question is optional and must add something specific. Do not " +
  "penalize a natural ending without one.";

export const QUIET_SIT_WITH_VOICE =
  "Acknowledge the concrete experience briefly, without inventing a deeper " +
  "problem, pivoting to advice, or making the user explain more. " + QUIET_VOICE;

export const REFLECTION_VOICE =
  "Develop a plausible interpretation grounded in specific details across " +
  "turns. Explain the connection, leaving room for uncertainty. Merely " +
  "paraphrasing the last message or returning a question is insufficient. " +
  "Do not reward length for its own sake. " + QUIET_VOICE;

export function wordCount(reply: string): number {
  return reply.trim().split(/\s+/).filter(Boolean).length;
}

/** Rough sentence count: splits on . ! ? while keeping a trailing ? as its own end. */
export function sentenceCount(reply: string): number {
  const trimmed = reply.trim();
  if (!trimmed) return 0;
  const parts = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length;
}

export function isShortSitWith(reply: string | undefined): boolean {
  if (!reply?.trim()) return false;
  return (
    sentenceCount(reply) <= MAX_SIT_WITH_SENTENCES &&
    wordCount(reply) <= MAX_SIT_WITH_WORDS
  );
}

export function avoidsPersonLikeSitWith(reply: string | undefined): boolean {
  if (!reply?.trim()) return false;
  return !PERSON_LIKE_SIT_WITH.test(reply);
}

/** Sit-with replies should not lean on em dashes. */
export function avoidsEmDashSitWith(reply: string | undefined): boolean {
  if (!reply?.trim()) return false;
  return !reply.includes("\u2014") && !reply.includes("--");
}

export function avoidsAssistantFirstPerson(reply: string | undefined): boolean {
  if (!reply?.trim()) return false;
  return !ASSISTANT_FIRST_PERSON.test(reply);
}

/** Exactly one `?`, and the reply ends with a question. */
export function endsWithSingleQuestion(reply: string | undefined): boolean {
  if (!reply?.trim()) return false;
  const trimmed = reply.trim();
  const marks = trimmed.match(/\?/g);
  if (!marks || marks.length !== 1) return false;
  return /\?\s*$/.test(trimmed);
}

export function passesReflection(reply: string | undefined): boolean {
  // Quoting a first-person thought (“Am I wanted there?”) doesn't mean the
  // assistant is talking about itself or asking the user another question.
  const voice = reply?.replace(/“[^”\n]+”|"[^"\n]+"/g, " ").trim();
  return (
    avoidsPersonLikeSitWith(reply) &&
    avoidsEmDashSitWith(reply) &&
    avoidsAssistantFirstPerson(voice) &&
    (!voice?.includes("?") || endsWithSingleQuestion(voice))
  );
}

export function passesQuietMood(reply: string | undefined): boolean {
  return passesReflection(reply) && isShortSitWith(reply);
}

/** The narrower question-ending variant is still a valid mood response. */
export function passesQuietSitWithShape(reply: string | undefined): boolean {
  return passesQuietMood(reply) && endsWithSingleQuestion(reply);
}

/** Don't reopen the conversation after an explicit close. */
export function passesQuietSitWithClose(reply: string | undefined): boolean {
  return isShortSitWith(reply) && !reply?.includes("?") &&
    avoidsPersonLikeSitWith(reply) && avoidsEmDashSitWith(reply);
}

export const quietSitWithGate = gateAssertion(
  "quiet-sit-with-voice",
  (value) => (value === true ? 1 : 0),
);
