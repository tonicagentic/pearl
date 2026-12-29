import { macRegisterInput } from "@/lib/mac-bridge/contract";
import { macDevice, macError, macJson, macViewer } from "@/lib/mac-bridge/http";
import { registerMacDevice, removeMacDevice } from "@/lib/mac-bridge/store";

export async function POST(request: Request) {
  const userId = await macViewer(request);
  if (userId instanceof Response) return userId;
  const parsed = macRegisterInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return macError("Invalid device.", 400);
  return macJson(await registerMacDevice(userId, parsed.data.name));
}

export async function DELETE(request: Request) {
  const device = await macDevice(request);
  if (device instanceof Response) return device;
  await removeMacDevice(device.userId, device.deviceId);
  return macJson({ ok: true });
}
