import { NextResponse } from "next/server";

import {
  CoderSettingsError,
  type CoderModelMode,
  type CoderPrMode,
  type CoderPushApproval,
  type CoderSettingsPatch,
} from "@/lib/coder/settings";
import {
  getCoderSettings,
  updateCoderSettings,
} from "@/lib/coder/settings-store";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

/**
 * Per-account Coder behavior settings. GET returns current preferences; POST
 * applies any provided fields for future Coder turns.
 */

async function requireViewer(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer || setupStatus.storageMode !== "database") return null;
  return viewer;
}

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }
  return NextResponse.json(await getCoderSettings(viewer.id));
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const patch: CoderSettingsPatch = {
      ...("modelMode" in body
        ? { modelMode: readString(body.modelMode, "Model") as CoderModelMode }
        : {}),
      ...("prMode" in body
        ? { prMode: readString(body.prMode, "Pull requests") as CoderPrMode }
        : {}),
      ...("pushApproval" in body
        ? {
            pushApproval: readString(
              body.pushApproval,
              "Push approvals",
            ) as CoderPushApproval,
          }
        : {}),
      ...("defaultRepo" in body
        ? { defaultRepo: readNullableString(body.defaultRepo, "Default repo") }
        : {}),
    };
    return NextResponse.json(await updateCoderSettings(viewer.id, patch));
  } catch (error) {
    const message =
      error instanceof CoderSettingsError
        ? error.message
        : "Could not save Coder settings.";
    const status = error instanceof CoderSettingsError ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

function readString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new CoderSettingsError(`${label} must be a string.`);
  }
  return value;
}

function readNullableString(value: unknown, label: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new CoderSettingsError(`${label} must be a string or null.`);
  }
  return value;
}
