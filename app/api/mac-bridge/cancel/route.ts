import { macCancelInput } from "@/lib/mac-bridge/contract";
import { macDevice, macError, macJson } from "@/lib/mac-bridge/http";
import { cancelMacOperations, revokeMacGrants } from "@/lib/mac-bridge/store";
import { wakeMacWaiter } from "@/lib/mac-bridge/wake";

export async function POST(request: Request) {
  const device = await macDevice(request);
  if (device instanceof Response) return device;
  const parsed = macCancelInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return macError("Invalid cancellation.", 400);
  const { chatId, operationId, revoke } = parsed.data;
  if (revoke) await revokeMacGrants(device.userId, device.deviceId, chatId);
  const cancelled = await cancelMacOperations(device.userId, { deviceId: device.deviceId, chatId, operationId });
  await Promise.all(cancelled.map(wakeMacWaiter));
  return macJson({ cancelled: cancelled.length });
}
