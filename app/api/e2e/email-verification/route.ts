import { NextResponse } from "next/server";

import {
  demoEmailVerificationRequestAuthorized,
  readE2eEmailVerification,
} from "@/lib/e2e/helpers";

/**
 * Local/demo only — exchanges the stable test code for Better Auth's latest
 * real one-time verification token. Production always returns 404.
 */
export async function POST(request: Request) {
  if (!demoEmailVerificationRequestAuthorized(request)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as {
    email?: string;
    code?: string;
  } | null;
  const email = body?.email?.trim().toLowerCase() ?? "";
  const code = body?.code?.trim() ?? "";
  if (!email || !code) {
    return NextResponse.json(
      { error: "Email and confirmation code are required." },
      { status: 400 },
    );
  }

  const capture = readE2eEmailVerification({ email, code });
  if (!capture) {
    return NextResponse.json(
      { error: "That demo confirmation code is invalid or no longer current." },
      { status: 400 },
    );
  }

  return NextResponse.json({
    token: capture.token,
    capturedAt: capture.capturedAt,
  });
}
