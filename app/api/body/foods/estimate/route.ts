import { NextResponse } from "next/server";
import { getBillingAccess } from "@/lib/billing/accounts";
import { withBodyApi, str } from "@/lib/body/api-helpers";
import { estimateFoodNutrition } from "@/lib/body/api";
import { isMealSlot } from "@/lib/body/slots";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export async function POST(request: Request) {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (viewer.isAnonymous) {
    return NextResponse.json(
      { error: "Sign in to estimate food nutrition." },
      { status: 403 },
    );
  }
  try {
    await enforceRateLimit({
      prefix: "body-food-estimate",
      key: viewer.id,
      limit: 20,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        { status: 429, headers: { "Retry-After": String(error.retryAfter) } },
      );
    }
    throw error;
  }
  if (setup.storageMode === "database") {
    const access = await getBillingAccess(viewer.id);
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Billing required.", reason: access.reason },
        { status: 402 },
      );
    }
  }

  return withBodyApi(request, async () => {
    const body = (await request.json()) as Record<string, unknown>;
    const name = str(body.name).trim();
    if (!name) throw new Error("name is required");
    const slot =
      body.slot === null || body.slot === "" || body.slot == null
        ? null
        : isMealSlot(body.slot)
          ? body.slot
          : (() => {
              throw new Error(`Invalid meal slot: ${String(body.slot)}`);
            })();
    return estimateFoodNutrition({ name, slot });
  });
}
