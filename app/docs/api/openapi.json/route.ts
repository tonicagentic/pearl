import { hasApiDocsAccess } from "@/lib/api-docs/session";
import spec from "@/lib/api-docs/openapi.generated.json";

export async function GET(request: Request) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (!(await hasApiDocsAccess(request.headers))) {
    return Response.json({ error: "Not found." }, { status: 404, headers });
  }
  return Response.json(spec, { headers });
}
