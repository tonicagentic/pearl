import { auth } from "@/lib/auth";
import { desktopError, desktopScope, privateHeaders } from "@/lib/desktop-replica/http";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { desktopModel, isSessionID, issueGrant, revokeGrant } from "./grant";

export async function POST(request: Request) {
  const scope = await desktopScope(request, {
    unauthorized: "Sign in to use Pearl Code.",
    unavailable: "Pearl inference is unavailable.",
  });
  if (scope instanceof Response) return scope;

  const body = await request.json().catch(() => null);
  if (!isSessionID(body?.sessionID) || typeof body.model !== "string" || !desktopModel(body.model)) {
    return desktopError("A Code session and a supported Pearl model are required.", 400);
  }
  try {
    await enforceRateLimit({ prefix: "desktop-inference-grants", key: scope.accountId, limit: 20, windowSeconds: 60 });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return Response.json({ error: error.message }, {
        status: 429, headers: { ...privateHeaders, "Retry-After": String(error.retryAfter) },
      });
    }
    throw error;
  }

  // Use only desktopScope's bearer, never ambient browser cookies. Retain the
  // login ID (not its bearer) so signing out invalidates outstanding grants.
  const login = await auth.api.getSession({ headers: scope.headers });
  if (!login || login.session.userId !== scope.accountId) return desktopError("Sign in to continue.", 401);
  return issueGrant(request, scope, login.session.id, body.sessionID, body.model);
}

export async function DELETE(request: Request) {
  return revokeGrant(request);
}
