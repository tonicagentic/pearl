import { readFile } from "node:fs/promises";
import { join } from "node:path";

const SOURCE_FILES: Record<string, string> = {
  "symbol.svg": "brand/pearl/symbol.svg",
  "wordmark.svg": "brand/pearl/wordmark.svg",
  "lockup.svg": "brand/pearl/lockup.svg",
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ asset: string }> },
) {
  const { asset } = await context.params;
  const relative = SOURCE_FILES[asset];
  if (!relative) {
    return new Response("Not found", { status: 404 });
  }

  const bytes = await readFile(join(process.cwd(), relative));
  return new Response(bytes, {
    headers: {
      "Cache-Control": "public, max-age=3600",
      "Content-Disposition": `attachment; filename="pearl-${asset}"`,
      "Content-Type": "image/svg+xml",
    },
  });
}