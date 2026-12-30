import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import type { Scope } from "./source";

export const privateHeaders = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
export const desktopError = (error: string, status: number) => Response.json({ error }, { status, headers: privateHeaders });

export async function desktopScope(
  request: Request,
  purpose: { unauthorized?: string; unavailable?: string } = {},
): Promise<Scope | Response> {
  const unauthorized = purpose.unauthorized ?? "Sign in to sync Pearl data.";
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) {
    return desktopError(unauthorized, 401);
  }
  const setup = await getSetupStatus();
  if (setup.authMode !== "email" && setup.authMode !== "vercel") {
    return desktopError(purpose.unauthorized ?? "Offline sync requires a signed-in Pearl account.", 401);
  }
  const headers = new Headers({ authorization });
  const viewer = await getServerViewer(setup, headers);
  if (!viewer || viewer.isAnonymous) return desktopError(unauthorized, 401);
  if (!setup.appReady || setup.storageMode !== "database") {
    return desktopError(purpose.unavailable ?? "Offline sync storage is unavailable.", 503);
  }
  return { accountId: viewer.id, authMode: setup.authMode, headers };
}
