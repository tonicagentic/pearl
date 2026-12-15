import { MutationConflict } from "@/lib/db/offline-mutations";

class InvalidMutationHeader extends Error {}

export function createKey(request: Request): string | undefined {
  const key = request.headers.get("Idempotency-Key");
  if (key === null) return undefined;
  if (!key.trim() || key.length > 255) {
    throw new InvalidMutationHeader("Idempotency-Key must be 1–255 characters.");
  }
  return key;
}

export function expectedVersion(request: Request): number | undefined {
  const value = request.headers.get("If-Unmodified-Since-Ms");
  if (value === null) return undefined;
  if (!/^\d+$/.test(value) || !Number.isFinite(new Date(Number(value)).getTime())) {
    throw new InvalidMutationHeader("If-Unmodified-Since-Ms must be epoch milliseconds.");
  }
  return Number(value);
}

export function mutationFailure(error: unknown, fallback?: string) {
  if (error instanceof MutationConflict) {
    return Response.json({ error: error.message, code: "conflict" }, { status: 409 });
  }
  if (!fallback && !(error instanceof InvalidMutationHeader)) throw error;
  return Response.json(
    { error: error instanceof Error ? error.message : fallback },
    { status: 400 },
  );
}

export async function deleteResponse(
  request: Request,
  resource: "Note" | "Project" | "Goal",
  remove: (version?: number) => Promise<boolean>,
) {
  try {
    return await remove(expectedVersion(request))
      ? Response.json({ ok: true })
      : Response.json({ error: `${resource} not found.` }, { status: 404 });
  } catch (error) {
    return mutationFailure(error);
  }
}
