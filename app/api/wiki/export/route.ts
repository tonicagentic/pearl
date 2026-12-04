import JSZip from "jszip";
import { NextResponse } from "next/server";

import { buildWikiExport } from "@/lib/db/wiki";
import { requireWikiViewer, wikiErrorResponse } from "@/lib/wiki/http";

export async function GET(request: Request) {
  const viewer = await requireWikiViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  try {
    const files = await buildWikiExport(viewer.id);
    const zip = new JSZip();
    for (const file of files) {
      zip.file(file.path, file.markdown);
    }
    if (files.length === 0) {
      zip.file("README.md", "# Wiki\n\nNo pages yet.\n");
    }

    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="pearl-wiki-${stamp}.zip"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
