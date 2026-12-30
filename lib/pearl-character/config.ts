import { z } from "zod";

export const colors = {
  ivory: "#e6e7f7",
  sage: "#dce5bd",
  butter: "#ffebba",
  blush: "#f7dfe1",
  sky: "#d2def4",
  lavender: "#e3d1f0",
} as const;

export const headwear = [
  "none", "cap", "beanie", "headphones", "cowboy", "crown", "cat-ears", "sprout",
] as const;
export const personalities = ["calm", "curious", "playful"] as const;

export const characterSchema = z.strictObject({
  version: z.literal(1),
  color: z.enum(Object.keys(colors) as (keyof typeof colors)[]),
  headwear: z.enum(headwear),
  glasses: z.boolean(),
  personality: z.enum(personalities),
});

export type Character = z.infer<typeof characterSchema>;
export type PearlPhase = "idle" | "thinking" | "answering";

export const defaultCharacter: Character = {
  version: 1,
  color: "ivory",
  headwear: "none",
  glasses: false,
  personality: "calm",
};

const retiredCharacterFields = ["material", "charm", "roundness", "asymmetry"] as const;

// Preserve the rest of an earlier saved look when a control is retired.
export function parseCharacter(input: unknown) {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const next = { ...(input as Record<string, unknown>) };
    for (const key of retiredCharacterFields) delete next[key];
    return characterSchema.safeParse(next);
  }
  return characterSchema.safeParse(input);
}

// Stable across devices, including for accounts that skip customization.
export function characterSeed(accountId: string): number {
  let seed = 2166136261;
  for (let i = 0; i < accountId.length; i++) {
    seed = Math.imul(seed ^ accountId.charCodeAt(i), 16777619);
  }
  return seed >>> 0;
}
