import { eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { userPearlCharacter } from "@/lib/db/schema";
import {
  defaultCharacter,
  parseCharacter,
  type Character,
} from "@/lib/pearl-character/config";

export async function getPearlCharacter(userId: string): Promise<Character> {
  const [row] = await db
    .select({ config: userPearlCharacter.config })
    .from(userPearlCharacter)
    .where(eq(userPearlCharacter.userId, userId))
    .limit(1);
  if (!row) return defaultCharacter;
  return parseCharacter(row.config).data ?? defaultCharacter;
}

export async function savePearlCharacter(userId: string, config: Character) {
  await db
    .insert(userPearlCharacter)
    .values({ userId, config })
    .onConflictDoUpdate({
      target: userPearlCharacter.userId,
      set: { config, updatedAt: new Date() },
    });
}
