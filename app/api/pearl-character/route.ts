import { ensureUserForPrincipal } from "@/lib/db/issues";
import { getPearlCharacter, savePearlCharacter } from "@/lib/db/pearl-character";
import { parseCharacter } from "@/lib/pearl-character/config";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function handle(request: Request, method: "GET" | "POST") {
  try {
    const setup = await getSetupStatus();
    const viewer = await getServerViewer(setup, request.headers);
    if (!viewer || viewer.isAnonymous || setup.storageMode !== "database") {
      return json({ error: "Sign in with durable storage configured." }, 401);
    }

    // Another tab can change the session cookie while this editor stays open.
    // The header is only a precondition; the session always selects the row.
    const expected = request.headers.get("X-Pearl-Account-Id");
    if (expected !== null && expected !== viewer.id) {
      return json({ error: "Account changed. Reload and try again." }, 409);
    }

    if (method === "GET") {
      return json({ character: await getPearlCharacter(viewer.id) });
    }

    const parsed = parseCharacter(await request.json().catch(() => null));
    if (!parsed.success) {
      return json({ error: "Invalid Pearl character." }, 400);
    }
    await ensureUserForPrincipal({
      principalId: viewer.id,
      attributes: { name: viewer.name, email: viewer.email },
    });
    await savePearlCharacter(viewer.id, parsed.data);
    return json({ character: parsed.data });
  } catch {
    return json({ error: "Could not access your Pearl character." }, 500);
  }
}

export async function GET(request: Request) {
  return handle(request, "GET");
}

export async function POST(request: Request) {
  return handle(request, "POST");
}
