import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// PDF attachment parsing, isolated from the route so it is unit-testable
// with plain `node --test` (this module only loads the pdf-inspector
// native package and node built-ins — no path aliases). The native
// binding is imported on first parse so Next.js can collect route config
// without requiring the platform optional dependency at build time.

type NativePackage = {
  readonly pkg: string;
  readonly file: string;
};

function nativePackageCandidates(): NativePackage[] {
  const { platform, arch } = process;

  if (platform === "darwin" && arch === "arm64") {
    return [
      {
        pkg: "pdf-inspector-darwin-arm64",
        file: "pdf-inspector.darwin-arm64.node",
      },
    ];
  }

  if (platform === "linux" && arch === "x64") {
    return [
      {
        pkg: "pdf-inspector-linux-x64-gnu",
        file: "pdf-inspector.linux-x64-gnu.node",
      },
      {
        pkg: "pdf-inspector-linux-x64-musl",
        file: "pdf-inspector.linux-x64-musl.node",
      },
    ];
  }

  if (platform === "linux" && arch === "arm64") {
    return [
      {
        pkg: "pdf-inspector-linux-arm64-gnu",
        file: "pdf-inspector.linux-arm64-gnu.node",
      },
      {
        pkg: "pdf-inspector-linux-arm64-musl",
        file: "pdf-inspector.linux-arm64-musl.node",
      },
    ];
  }

  return [];
}

function existingFile(path: string): string | null {
  return existsSync(/* turbopackIgnore: true */ path) ? path : null;
}

function pnpmBindingPath(root: string, candidate: NativePackage): string | null {
  const store = join(root, "node_modules", ".pnpm");
  if (!existsSync(/* turbopackIgnore: true */ store)) return null;

  const prefix = `@firecrawl+${candidate.pkg}@`;
  for (const entry of readdirSync(/* turbopackIgnore: true */ store)) {
    if (!entry.startsWith(prefix)) continue;
    const hit = existingFile(
      join(store, entry, "node_modules", "@firecrawl", candidate.pkg, candidate.file),
    );
    if (hit) return hit;
  }

  return null;
}

/**
 * Absolute path of the current platform's pdf-inspector `.node` binding.
 * Next relocates the wrapper into a hashed external module, so the loader's
 * optional-package lookup can fail even when the binding is installed.
 */
export function resolvePdfInspectorNativeLibrary(): string | null {
  const roots = [process.cwd(), "/var/task"];

  for (const candidate of nativePackageCandidates()) {
    for (const root of roots) {
      const copied = existingFile(join(root, "native-bindings", candidate.file));
      if (copied) return copied;

      const hoisted = existingFile(
        join(root, "node_modules", "@firecrawl", candidate.pkg, candidate.file),
      );
      if (hoisted) return hoisted;

      const besideWrapper = existingFile(
        join(root, "node_modules", "@firecrawl", "pdf-inspector", candidate.file),
      );
      if (besideWrapper) return besideWrapper;

      const stored = pnpmBindingPath(root, candidate);
      if (stored) return stored;
    }
  }

  return null;
}

function describeNativeSearch(): string {
  const roots = [process.cwd(), "/var/task"];
  const parts: string[] = [];

  for (const root of roots) {
    const copiedDir = join(root, "native-bindings");
    if (existsSync(/* turbopackIgnore: true */ copiedDir)) {
      parts.push(
        `${copiedDir}: ${readdirSync(/* turbopackIgnore: true */ copiedDir).join(",")}`,
      );
    } else {
      parts.push(`${copiedDir}: missing`);
    }
  }

  return parts.join(" | ");
}

function errorChain(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;

  while (current && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error) {
      parts.push(current.message);
      current = current.cause;
      continue;
    }
    parts.push(String(current));
    break;
  }

  return parts.join(" | ");
}

function isNativeBindingFailure(detail: string): boolean {
  return /Cannot find native binding|Failed to load native binding|Failed to load external module|NAPI_RS_NATIVE_LIBRARY_PATH/i.test(
    detail,
  );
}

function clientParseMessage(prefix: string, error: unknown): string {
  const detail = errorChain(error);
  if (isNativeBindingFailure(detail)) {
    console.error(`[pdf] ${prefix}: ${detail}`);
    return `${prefix}: PDF parser failed to load on the server.`;
  }
  return `${prefix}: ${error instanceof Error ? error.message : String(error)}`;
}

async function loadPdfInspector() {
  const nativePath = resolvePdfInspectorNativeLibrary();
  if (nativePath) {
    // napi-rs skips its normal lookup when this env var is set. Only set it
    // after the binding actually loads, so a bad absolute path cannot hide a
    // working copy sitting beside the wrapper.
    try {
      process.dlopen({ exports: {} } as NodeModule, nativePath);
      process.env.NAPI_RS_NATIVE_LIBRARY_PATH = nativePath;
      console.info(`[pdf] Using native binding ${nativePath}`);
    } catch (error) {
      delete process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
      console.error(
        `[pdf] Native binding at ${nativePath} failed to load: ${errorChain(error)}`,
      );
    }
  } else {
    console.error(
      `[pdf] Could not resolve the ${process.platform}-${process.arch} pdf-inspector native binding. ${describeNativeSearch()}`,
    );
  }

  return import("@firecrawl/pdf-inspector");
}

export const EXTRACTED_TEXT_LIMIT = 50_000;

export type PdfPage = {
  /** 1-indexed page number. */
  readonly page: number;
  readonly markdown: string;
};

export type ParsedPdfAttachment = {
  readonly ok: true;
  readonly pdfType: string;
  readonly pageCount: number;
  /** Pages whose text needs OCR (scanned/image-based), 1-indexed. */
  readonly pagesNeedingOcr: readonly number[];
  /** Per-page markdown, in document order. */
  readonly pages: readonly PdfPage[];
  /** All pages joined with blank-line separators. */
  readonly joined: string;
  /** `joined` bounded to EXTRACTED_TEXT_LIMIT with a continuation marker. */
  readonly bounded: string;
  readonly truncated: boolean;
};

export type PdfParseFailure =
  | { readonly ok: false; readonly reason: "parse_failed"; readonly message: string }
  | { readonly ok: false; readonly reason: "no_extractable_text"; readonly message: string };

export type PdfParseResult = ParsedPdfAttachment | PdfParseFailure;

/**
 * Classify-then-extract with the pdf-inspector async variants (libuv thread
 * pool — never blocks the event loop). Failure modes resolve to a
 * `PdfParseFailure` instead of throwing so callers can degrade gracefully.
 */
export async function parsePdfAttachment(bytes: Buffer): Promise<PdfParseResult> {
  let pdfType: string;
  let pageCount: number;
  let pagesNeedingOcr: readonly number[];

  try {
    const { classifyPdfAsync } = await loadPdfInspector();
    const classified = await classifyPdfAsync(bytes);
    pdfType = String(classified.pdfType);
    pageCount = classified.pageCount;
    pagesNeedingOcr = classified.pagesNeedingOcr ?? [];
  } catch (error) {
    return {
      ok: false,
      reason: "parse_failed",
      message: clientParseMessage("PDF classification failed", error),
    };
  }

  if (pdfType === "Scanned" || pdfType === "ImageBased") {
    return {
      ok: false,
      reason: "no_extractable_text",
      message:
        "This PDF has no extractable text layer (it is scanned or image-based); its contents cannot be read without OCR.",
    };
  }

  let perPage: Array<{ page: number; markdown: string }>;

  try {
    const { extractPagesMarkdownAsync } = await loadPdfInspector();
    const extracted = await extractPagesMarkdownAsync(bytes);
    perPage = extracted.pages.map((page) => ({
      page: page.page + 1,
      markdown: page.markdown ?? "",
    }));
  } catch (error) {
    return {
      ok: false,
      reason: "parse_failed",
      message: clientParseMessage("PDF text extraction failed", error),
    };
  }

  if (perPage.length === 0) {
    return {
      ok: false,
      reason: "no_extractable_text",
      message: "No pages were found in this PDF.",
    };
  }

  const joined = perPage
    .map((page) => `[page ${page.page}]\n${page.markdown}`)
    .join("\n\n");

  const truncated = joined.length > EXTRACTED_TEXT_LIMIT;

  return {
    ok: true,
    pdfType,
    pageCount,
    pagesNeedingOcr,
    pages: perPage,
    joined,
    bounded: truncated
      ? `${joined.slice(0, EXTRACTED_TEXT_LIMIT)}\n\n[Document truncated at ${EXTRACTED_TEXT_LIMIT} characters — it continues.]`
      : joined,
    truncated,
  };
}
