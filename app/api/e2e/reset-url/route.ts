import { NextResponse } from "next/server";

import { e2eRequestAuthorized, readE2eResetCapture } from "@/lib/e2e/helpers";

/** Local Maestro only — returns the last captured password-reset URL. */
export async function GET(request: Request) {
  if (!e2eRequestAuthorized(request)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const email = new URL(request.url).searchParams.get("email")?.trim().toLowerCase();
  const capture = readE2eResetCapture();
  if (!capture) {
    return NextResponse.json({ error: "No reset URL captured." }, { status: 404 });
  }
  if (email && capture.email !== email) {
    return NextResponse.json(
      { error: "Captured reset URL is for a different email." },
      { status: 404 },
    );
  }

  return NextResponse.json({
    email: capture.email,
    url: capture.url,
    token: capture.token,
    capturedAt: capture.capturedAt,
  });
}
