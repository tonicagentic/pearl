import { createSearchAPI } from "fumadocs-core/search/server";
import { hasApiDocsAccess } from "@/lib/api-docs/session";
import { searchIndexes } from "../site";

const search = createSearchAPI("advanced", { indexes: searchIndexes });

export async function GET(request: Request) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (!(await hasApiDocsAccess(request.headers))) {
    return Response.json({ error: "Not found." }, { status: 404, headers });
  }
  const response = await search.GET(request);
  const resultHeaders = new Headers(response.headers);
  for (const [name, value] of Object.entries(headers)) resultHeaders.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: resultHeaders,
  });
}
