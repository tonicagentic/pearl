import { NextResponse } from "next/server";

import {
  clearE2eExhaustion,
  e2eRequestAuthorized,
  exhaustFriendTrial,
} from "@/lib/e2e/helpers";

/** Local Maestro only — exhaust the friend-trial soft cap for an email. */
export async function POST(request: Request) {
  if (!e2eRequestAuthorized(request)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as {
    email?: string;
    clear?: boolean;
  } | null;
  const email = body?.email?.trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "email is required." }, { status: 400 });
  }

  try {
    if (body?.clear) {
      await clearE2eExhaustion(email);
    }
    const result = await exhaustFriendTrial(email);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Could not exhaust trial.",
      },
      { status: 400 },
    );
  }
}
