import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { MAC_DEVICE_HEADER, MAC_SECRET_HEADER, macBridgeEnabled } from "./contract.ts";
import { authenticateMacDevice } from "./store.ts";

export const macHeaders = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
export const macJson = (body: unknown, status = 200) => Response.json(body, { status, headers: macHeaders });
export const macError = (error: string, status: number) => macJson({ error }, status);

export async function macViewer(request: Request): Promise<string | Response> {
  if (!macBridgeEnabled()) return macError("Not found.", 404);
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return macError("Sign in to use This Mac.", 401);
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") return macError("Unavailable.", 503);
  const viewer = await getServerViewer(setup, new Headers({ authorization }));
  if (!viewer || viewer.isAnonymous) return macError("Sign in to use This Mac.", 401);
  return viewer.id;
}

export async function macDevice(request: Request): Promise<{ userId: string; deviceId: string } | Response> {
  const userId = await macViewer(request);
  if (userId instanceof Response) return userId;
  const deviceId = request.headers.get(MAC_DEVICE_HEADER);
  if (!await authenticateMacDevice(userId, deviceId, request.headers.get(MAC_SECRET_HEADER))) {
    return macError("This Mac is not registered.", 403);
  }
  return { userId, deviceId: deviceId! };
}
