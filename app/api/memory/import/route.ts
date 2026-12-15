import { ensureUserForPrincipal } from "@/lib/db/issues";
import { getUserProfile, patchUserProfile } from "@/lib/db/profile";
import { importKey, runImport, startImport } from "@/lib/memory/import-batch";
import { fields } from "@/lib/memory/import-review";
import { listProfileMemory, mutateProfileMemory } from "@/lib/memory/profile-document";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function scope(request: Request) {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || !viewer || viewer.isAnonymous || setup.storageMode !== "database") return null;
  return { viewer, authMode: setup.authMode, key: importKey(secret, viewer.id) };
}

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const account = await scope(request);
  if (!account) return reply({ error: "Sign in to import." }, 401);
  try {
    const row = await getUserProfile(account.viewer.id);
    const profile = Object.fromEntries(fields.map((field) => [field, row?.[field] ?? null]));
    return reply({ profile, receipt: startImport(account.key) });
  } catch {
    return reply({ error: "Could not load Profile." }, 503);
  }
}

export async function POST(request: Request) {
  const account = await scope(request);
  if (!account) return reply({ error: "Sign in to import." }, 401);
  const { viewer, authMode, key } = account;
  const userId = viewer.id;
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return reply({ error: "Expected JSON." }, 415);
  }
  try {
    const body = await request.json();
    return reply(await runImport(body, key, {
      profile: () => getUserProfile(userId),
      patch: async (input, expected) => {
        await ensureUserForPrincipal({
          principalId: userId, attributes: { name: viewer.name, email: viewer.email },
        });
        return patchUserProfile(userId, input, expected);
      },
      list: () => listProfileMemory(authMode, userId),
      mutate: (op) => mutateProfileMemory(authMode, userId, op),
    }));
  } catch {
    return reply({ error: "Invalid import or account changed." }, 400);
  }
}
