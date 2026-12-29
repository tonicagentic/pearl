import { macJson, macViewer } from "@/lib/mac-bridge/http";

export async function GET(request: Request) {
  const userId = await macViewer(request);
  if (userId instanceof Response) return userId;
  return macJson({ enabled: true, version: 1 });
}
