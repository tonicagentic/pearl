import { desktopError, desktopScope, privateHeaders } from "@/lib/desktop-replica/http";
import { desktopBlob } from "@/lib/desktop-replica/source";

export async function GET(request: Request) {
  const scope = await desktopScope(request);
  if (scope instanceof Response) return scope;
  const params = new URL(request.url).searchParams;
  const id = params.get("id"), revision = params.get("revision");
  if (!id || id.length > 4096 || !revision || !/^[a-f0-9]{64}$/.test(revision)) {
    return desktopError("An offline file ID and revision are required.", 400);
  }
  try {
    const blob = await desktopBlob(scope, id, revision);
    if (!blob?.bytes) return desktopError("This file revision is unavailable.", 404);
    const bytes = blob.bytes;
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(bytes); controller.close(); },
    }), { headers: {
      ...privateHeaders, "content-type": "application/octet-stream", "content-disposition": "attachment",
      "content-length": String(bytes.length), "content-security-policy": "sandbox; default-src 'none'",
    } });
  } catch {
    return desktopError("Could not read the offline file. Try again later.", 503);
  }
}
