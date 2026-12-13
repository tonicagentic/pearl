import { NextResponse } from "next/server";

import {
  emailHasAccount,
  isPlausibleAuthEmail,
  normalizeAuthEmail,
} from "@/lib/auth-email-status";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { getSetupStatus } from "@/lib/setup";

function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "unknown";
}

/**
 * Public probe used by the native email-first auth gate: known addresses
 * continue into sign-in (“Welcome back”); unknown ones into sign-up.
 * Rate-limited per IP to prevent bulk account enumeration.
 * Returns only `{ exists }` — no other account fields.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit({
      prefix: "auth-email-status",
      key: clientIpFromRequest(request),
      limit: 20,
      windowSeconds: 15 * 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: 429,
          headers: { "Retry-After": String(error.retryAfter) },
        },
      );
    }
    throw error;
  }

  const setupStatus = await getSetupStatus();
  if (
    !setupStatus.databaseConfigured ||
    !setupStatus.databaseSchemaReady ||
    !setupStatus.authReady
  ) {
    return NextResponse.json({ exists: false }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const email =
    typeof body === "object" &&
    body !== null &&
    "email" in body &&
    typeof (body as { email: unknown }).email === "string"
      ? normalizeAuthEmail((body as { email: string }).email)
      : "";

  if (!isPlausibleAuthEmail(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }

  const exists = await emailHasAccount(email);
  return NextResponse.json({ exists });
}
