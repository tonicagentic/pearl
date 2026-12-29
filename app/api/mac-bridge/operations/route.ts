import { macDevice, macJson } from "@/lib/mac-bridge/http";
import { deviceMacOperations } from "@/lib/mac-bridge/store";

export async function GET(request: Request) {
  const device = await macDevice(request);
  if (device instanceof Response) return device;
  return macJson(await deviceMacOperations(device.userId, device.deviceId));
}
