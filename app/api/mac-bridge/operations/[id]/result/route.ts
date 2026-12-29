import { MAC_IMAGE_MAX_BASE64, MAC_RESULT_MAX_BYTES, macResultInput } from "@/lib/mac-bridge/contract";
import { macDevice, macError, macJson } from "@/lib/mac-bridge/http";
import { completeMacOperation } from "@/lib/mac-bridge/store";
import { wakeMacWaiter } from "@/lib/mac-bridge/wake";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const device = await macDevice(request);
  if (device instanceof Response) return device;
  const raw = await request.text();
  if (raw.length > MAC_RESULT_MAX_BYTES + MAC_IMAGE_MAX_BASE64 + 1024) return macError("Result too large.", 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return macError("Invalid result.", 400); }
  const parsed = macResultInput.safeParse(body);
  if (!parsed.success) return macError("Invalid result.", 400);
  if (Buffer.byteLength(JSON.stringify(parsed.data.result)) > MAC_RESULT_MAX_BYTES) {
    return macError("Result too large.", 413);
  }
  const operation = await completeMacOperation(
    device.userId, device.deviceId, (await params).id, parsed.data.result, parsed.data.image);
  if (!operation) return macError("Operation unavailable.", 409);
  await wakeMacWaiter(operation);
  return macJson({ ok: true });
}
