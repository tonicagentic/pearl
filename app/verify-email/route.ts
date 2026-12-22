import { NextResponse } from "next/server";

export function GET(request: Request) {
  const incoming = new URL(request.url);
  const token = incoming.searchParams.get("token")?.trim();
  if (!token) {
    return NextResponse.redirect(new URL("/?emailVerification=missing", incoming));
  }

  const verify = new URL("/api/auth/verify-email", incoming);
  verify.searchParams.set("token", token);
  verify.searchParams.set(
    "callbackURL",
    new URL("/?emailVerification=complete", incoming).toString(),
  );
  return NextResponse.redirect(verify);
}
