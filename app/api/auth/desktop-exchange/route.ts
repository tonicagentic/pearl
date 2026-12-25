import { and, eq, gt } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { consumeDesktopCode, desktopScheme, isHandoffSecret } from "@/lib/auth/desktop-handoff";
import { db } from "@/lib/db/client";
import { session } from "@/lib/db/schema";
import { enforceRateLimit, getClientIp, RateLimitError } from "@/lib/rate-limit";

const noCache = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !("scheme" in body) || !("code" in body) || !("verifier" in body)) {
    return Response.json({ message: "Invalid sign-in request." }, { status: 400, headers: noCache });
  }
  const scheme = desktopScheme(body.scheme);
  if (!scheme || !isHandoffSecret(body.code) || !isHandoffSecret(body.verifier)) {
    return Response.json({ message: "Invalid sign-in request." }, { status: 400, headers: noCache });
  }

  try {
    await enforceRateLimit({ key: getClientIp(request), prefix: "desktop-oauth-exchange", limit: 30, windowSeconds: 60 });
    const id = await consumeDesktopCode(scheme, body.code, body.verifier);
    if (id) {
      const [browserSession] = await db.select({ userId: session.userId }).from(session)
        .where(and(eq(session.id, id), gt(session.expiresAt, new Date()))).limit(1);
      if (browserSession) {
        const { internalAdapter } = await auth.$context;
        const desktop = await internalAdapter.createSession(browserSession.userId);
        if (desktop?.token) return Response.json({ token: desktop.token }, { headers: noCache });
      }
    }
    return Response.json({ message: "This sign-in attempt has expired. Start again from Pearl." }, {
      status: 401, headers: noCache,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return Response.json({ message: error.message }, {
        status: 429, headers: { ...noCache, "Retry-After": String(error.retryAfter) },
      });
    }
    return Response.json({ message: "Could not finish sign-in. Please try again." }, { status: 503, headers: noCache });
  }
}
