import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import {
  isBuiltinSpecialistSlug,
  type BuiltinSpecialistSlug,
} from "@/lib/builtin-specialists/catalog";
import {
  isAgentIntegrationId,
  type AgentIntegrationId,
} from "@/lib/custom-agents/integrations";
import { db } from "@/lib/db/client";
import {
  builtinSpecialistIntegration,
  builtinSpecialistPref,
} from "@/lib/db/schema";

const MAX_INSTRUCTIONS = 20_000;

export type BuiltinSpecialistPrefs = {
  readonly slug: BuiltinSpecialistSlug;
  readonly instructions: string;
  readonly integrationsConfigured: boolean;
  readonly integrations: readonly AgentIntegrationId[];
};

export class BuiltinSpecialistPrefsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BuiltinSpecialistPrefsError";
  }
}

function requireSlug(slug: string): BuiltinSpecialistSlug {
  if (!isBuiltinSpecialistSlug(slug)) {
    throw new BuiltinSpecialistPrefsError("Unknown builtin specialist.");
  }
  return slug;
}

export async function getBuiltinSpecialistPrefs(
  userId: string,
  slug: string,
): Promise<BuiltinSpecialistPrefs> {
  const key = requireSlug(slug);
  const rows = await db
    .select({
      instructions: builtinSpecialistPref.instructions,
      integrationsConfigured: builtinSpecialistPref.integrationsConfigured,
      connectionId: builtinSpecialistIntegration.connectionId,
    })
    .from(builtinSpecialistPref)
    .leftJoin(builtinSpecialistIntegration, and(
      eq(builtinSpecialistPref.userId, builtinSpecialistIntegration.userId),
      eq(builtinSpecialistPref.slug, builtinSpecialistIntegration.slug),
    ))
    .where(
      and(
        eq(builtinSpecialistPref.userId, userId),
        eq(builtinSpecialistPref.slug, key),
      ),
    )
    .orderBy(asc(builtinSpecialistIntegration.connectionId));

  const pref = rows[0];
  const integrations: AgentIntegrationId[] = [];
  for (const row of rows) {
    if (row.connectionId && isAgentIntegrationId(row.connectionId)) {
      integrations.push(row.connectionId);
    }
  }

  return {
    slug: key,
    instructions: pref?.instructions ?? "",
    integrationsConfigured: pref?.integrationsConfigured ?? false,
    integrations,
  };
}

export async function updateBuiltinSpecialistPrefs(
  userId: string,
  slug: string,
  input: {
    readonly instructions?: string;
    readonly connectionIds?: readonly string[];
  },
): Promise<BuiltinSpecialistPrefs> {
  const key = requireSlug(slug);
  const now = new Date();

  if (input.instructions !== undefined || input.connectionIds !== undefined) {
    const instructions =
      input.instructions !== undefined
        ? input.instructions.trim().slice(0, MAX_INSTRUCTIONS)
        : undefined;

    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(builtinSpecialistPref)
        .where(
          and(
            eq(builtinSpecialistPref.userId, userId),
            eq(builtinSpecialistPref.slug, key),
          ),
        )
        .limit(1);

      const nextInstructions =
        instructions !== undefined
          ? instructions
          : (existing?.instructions ?? "");
      const nextConfigured =
        input.connectionIds !== undefined
          ? true
          : (existing?.integrationsConfigured ?? false);

      if (existing) {
        await tx
          .update(builtinSpecialistPref)
          .set({
            instructions: nextInstructions,
            integrationsConfigured: nextConfigured,
            updatedAt: now,
          })
          .where(
            and(
              eq(builtinSpecialistPref.userId, userId),
              eq(builtinSpecialistPref.slug, key),
            ),
          );
      } else {
        await tx.insert(builtinSpecialistPref).values({
          userId,
          slug: key,
          instructions: nextInstructions,
          integrationsConfigured: nextConfigured,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (input.connectionIds !== undefined) {
        const unique = [
          ...new Set(input.connectionIds.filter(isAgentIntegrationId)),
        ] as AgentIntegrationId[];

        await tx
          .delete(builtinSpecialistIntegration)
          .where(
            and(
              eq(builtinSpecialistIntegration.userId, userId),
              eq(builtinSpecialistIntegration.slug, key),
            ),
          );

        for (const connectionId of unique) {
          await tx.insert(builtinSpecialistIntegration).values({
            id: randomUUID(),
            userId,
            slug: key,
            connectionId,
          });
        }
      }
    });
  }

  return getBuiltinSpecialistPrefs(userId, key);
}

/** Allowlist when configured; null means ungated. */
export async function listBuiltinSpecialistIntegrationAllowlist(
  userId: string,
  slug: string,
): Promise<ReadonlySet<AgentIntegrationId> | null> {
  if (!isBuiltinSpecialistSlug(slug)) return null;
  const prefs = await getBuiltinSpecialistPrefs(userId, slug);
  if (!prefs.integrationsConfigured) return null;
  return new Set(prefs.integrations);
}
