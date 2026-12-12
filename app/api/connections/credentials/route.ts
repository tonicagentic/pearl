import { NextResponse } from "next/server";

import { isVaultProviderId } from "@/lib/connections/credential-providers";
import {
  deleteUserConnectorCredential,
  listUserConnectorCredentials,
  saveUserConnectorCredential,
} from "@/lib/connections/credentials-store";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

async function requireViewer(request: Request) {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) {
    return {
      error: NextResponse.json(
        { error: "Sign in required." },
        { status: 401, headers: PRIVATE },
      ),
    };
  }
  return { viewer };
}

/** List sanitized credential-connector statuses for the signed-in user. */
export async function GET(request: Request) {
  const auth = await requireViewer(request);
  if ("error" in auth) return auth.error;
  try {
    const credentials = await listUserConnectorCredentials(auth.viewer.id);
    return NextResponse.json({ credentials }, { headers: PRIVATE });
  } catch (cause) {
    return NextResponse.json(
      {
        error:
          cause instanceof Error
            ? cause.message
            : "Could not load credential connections.",
      },
      { status: 500, headers: PRIVATE },
    );
  }
}

/** Validate, encrypt, and save a per-user connector credential. */
export async function POST(request: Request) {
  const auth = await requireViewer(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    providerId?: unknown;
    fields?: unknown;
  } | null;

  if (!isVaultProviderId(body?.providerId)) {
    return NextResponse.json(
      { error: "Unknown credential provider." },
      { status: 400, headers: PRIVATE },
    );
  }
  if (!body?.fields || typeof body.fields !== "object" || Array.isArray(body.fields)) {
    return NextResponse.json(
      { error: "Credential fields are required." },
      { status: 400, headers: PRIVATE },
    );
  }

  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(
    body.fields as Record<string, unknown>,
  )) {
    if (typeof value === "string") fields[key] = value;
  }

  try {
    const credential = await saveUserConnectorCredential(
      auth.viewer.id,
      body.providerId,
      fields,
    );
    return NextResponse.json({ credential }, { headers: PRIVATE });
  } catch (cause) {
    return NextResponse.json(
      {
        error:
          cause instanceof Error
            ? cause.message
            : "Could not save credentials.",
      },
      { status: 400, headers: PRIVATE },
    );
  }
}

/** Disconnect and delete an encrypted per-user connector credential. */
export async function DELETE(request: Request) {
  const auth = await requireViewer(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const providerId = url.searchParams.get("providerId");
  if (!isVaultProviderId(providerId)) {
    return NextResponse.json(
      { error: "Unknown credential provider." },
      { status: 400, headers: PRIVATE },
    );
  }
  await deleteUserConnectorCredential(auth.viewer.id, providerId);
  return NextResponse.json({ ok: true, providerId }, { headers: PRIVATE });
}
