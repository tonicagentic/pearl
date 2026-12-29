import { macDevice, macError, macJson } from "@/lib/mac-bridge/http";
import { claimMacOperation } from "@/lib/mac-bridge/store";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const device = await macDevice(request);
  if (device instanceof Response) return device;
  const operation = await claimMacOperation(device.userId, device.deviceId, (await params).id);
  if (!operation) return macError("Operation unavailable.", 409);
  const { id, chatId, grantId, sessionId, turnId, tool, input } = operation;
  return macJson({ operation: { id, chatId, grantId, sessionId, turnId, tool, input } });
}
