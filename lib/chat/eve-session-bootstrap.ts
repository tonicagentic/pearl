import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClientSessionState } from "eve/client";

export const EVE_BOOTSTRAP_OWNER_HEADER = "x-pearl-bootstrap-owner";

export function serverChatArchiveEnabled(env = process.env) {
  return env.PEARL_CHAT_ARCHIVE_SERVER === "1";
}

export class EveSessionBootstrapError extends Error {
  constructor() {
    super("Could not prepare an eve session. Retry preparation with the same request ID.");
  }
}

async function eveOrigin(): Promise<string> {
  // Never send cookies or bearer credentials to the request's Host/URL.
  const configured = process.env.EVE_BASE_URL?.trim();
  if (configured) return new URL(configured).origin;
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "development" && process.env.VERCEL_URL) {
    return new URL(`https://${process.env.VERCEL_URL}`).origin;
  }
  if (process.env.NODE_ENV !== "production") {
    const raw = await readFile(join(process.cwd(), ".eve/next-dev-server.json"), "utf8");
    const origin: unknown = JSON.parse(raw).origin;
    if (typeof origin !== "string") throw new EveSessionBootstrapError();
    return new URL(origin).origin;
  }
  const origin = process.env.EVE_NEXT_PRODUCTION_ORIGIN?.trim() ||
    `http://127.0.0.1:${process.env.EVE_NEXT_PRODUCTION_PORT?.trim() || "4274"}`;
  return new URL(origin).origin;
}

/** Create through the same public eve channel the client will attach to.
 * The body is deliberately empty. Some eve releases return a bootstrap
 * delivery ID; it is not acceptance of the user's message. */
export async function prewarmBoundEveSession(
  userId: string,
  requestHeaders: Headers,
  signal?: AbortSignal,
  fetchSession: typeof fetch = fetch,
): Promise<ClientSessionState> {
  try {
    const url = new URL("/eve/v1/session", await eveOrigin());
    const headers = new Headers({ [EVE_BOOTSTRAP_OWNER_HEADER]: userId, "content-type": "application/json" });
    for (const name of ["authorization", "cookie"]) {
      const value = requestHeaders.get(name);
      if (value) headers.set(name, value);
    }
    if (process.env.VERCEL === "1" && process.env.VERCEL_URL &&
        url.origin === new URL(`https://${process.env.VERCEL_URL}`).origin &&
        process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
      headers.set("x-vercel-protection-bypass", process.env.VERCEL_AUTOMATION_BYPASS_SECRET);
    }
    const timeout = AbortSignal.timeout(25_000);
    const response = await fetchSession(url, {
      method: "POST",
      headers,
      body: "{}",
      cache: "no-store",
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.status !== 202) throw new EveSessionBootstrapError();
    const body = await response.json() as { sessionId?: unknown };
    if (typeof body.sessionId !== "string" || !body.sessionId || body.sessionId.length > 256 ||
        body.sessionId.trim() !== body.sessionId ||
        response.headers.get("x-eve-session-id") !== body.sessionId) throw new EveSessionBootstrapError();
    return { sessionId: body.sessionId, streamIndex: 0 };
  } catch {
    throw new EveSessionBootstrapError();
  }
}
