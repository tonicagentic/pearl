import { and, eq, isNull } from "drizzle-orm";

import {
  decryptNullableUserField,
  encryptNullableUserField,
  getOrCreateUserDataKey,
  getUserDataKeyIfPresent,
} from "@/lib/crypto/user-envelope";
import { db } from "@/lib/db/client";
import { userProfile, type UserProfile } from "@/lib/db/schema";
import {
  PROFILE_FIELDS,
  ProfileValidationError,
  profilePatch,
  type ProfileField,
  type ProfileFormInput,
} from "@/lib/profile/validation";

function decryptProfileRow(row: UserProfile, dataKey: Buffer | null): UserProfile {
  return {
    ...row,
    healthNotes: decryptNullableUserField(row.healthNotes, dataKey),
  };
}

async function readStoredProfile(userId: string) {
  const [row] = await db
    .select()
    .from(userProfile)
    .where(eq(userProfile.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  const row = await readStoredProfile(userId);
  if (!row || row.healthNotes === null) return row;
  return decryptProfileRow(row, await getUserDataKeyIfPresent(userId));
}

export class ProfileConflictError extends Error {
  constructor() {
    super("Profile changed. Reload and review the change before saving again.");
  }
}

/** Legacy Settings clients have no baseline; still guard the read-to-write gap. */
export async function upsertUserProfile(
  userId: string,
  input: ProfileFormInput,
): Promise<UserProfile> {
  return writeProfile(userId, input);
}

/** Compare every supplied field to the caller's reviewed value, including null. */
export async function patchUserProfile(
  userId: string,
  input: ProfileFormInput,
  expected: ProfileFormInput,
): Promise<UserProfile> {
  if (!expected || typeof expected !== "object") throw new ProfileConflictError();
  return writeProfile(userId, input, expected);
}

async function writeProfile(
  userId: string,
  input: ProfileFormInput,
  expected?: ProfileFormInput,
): Promise<UserProfile> {
  const patch = profilePatch(input);
  const fields = PROFILE_FIELDS.filter(key => patch[key] !== undefined);
  if (!fields.length) throw new ProfileValidationError("No profile fields supplied.");
  if (expected && fields.some(key => !Object.hasOwn(expected, key) || expected[key] === undefined)) {
    throw new ProfileConflictError();
  }

  const stored = await readStoredProfile(userId);
  let dataKey = stored?.healthNotes ? await getUserDataKeyIfPresent(userId) : null;
  const current = stored && decryptProfileRow(stored, dataKey);
  if (expected && fields.some(key => (current?.[key] ?? null) !== expected[key])) {
    throw new ProfileConflictError();
  }
  const changes: Partial<Record<ProfileField, string | null>> = {};
  for (const field of fields) {
    const value = patch[field] ?? null;
    if ((current?.[field] ?? null) === value) continue;
    if (field === "healthNotes" && value !== null) {
      dataKey ??= await getOrCreateUserDataKey(userId);
      if (!dataKey) throw new Error("Profile encryption is not configured.");
    }
    changes[field] = field === "healthNotes" ? encryptNullableUserField(value, dataKey) : value;
  }
  if (current && !Object.keys(changes).length) return current;

  // Compare the original ciphertext, not a fresh randomized encryption. Guard
  // unchanged supplied fields too; a reviewed multi-field patch is all or none.
  const matches = and(...fields.map(field => {
    const prior = stored?.[field];
    return prior == null ? isNull(userProfile[field]) : eq(userProfile[field], prior);
  }));
  const set = { ...changes, updatedAt: new Date() };
  const [row] = stored
    ? await db.update(userProfile).set(set)
        .where(and(eq(userProfile.userId, userId), matches)).returning()
    : await db.insert(userProfile).values({ userId, ...set })
        .onConflictDoUpdate({ target: userProfile.userId, set, setWhere: matches }).returning();
  if (!row) throw new ProfileConflictError();
  // A concurrent edit to an unrelated field may have added health notes.
  return decryptProfileRow(row, dataKey ?? (row.healthNotes ? await getUserDataKeyIfPresent(userId) : null));
}
