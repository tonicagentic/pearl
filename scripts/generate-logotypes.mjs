/**
 * Outline Tonic product logotypes from Aspekta at the locked wordmark spec:
 * 64px, all caps, −3% tracking. Writes components/brand/logotype-paths.ts.
 *
 * Usage: pnpm generate:logotypes
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import opentype from "opentype.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const FONT_SIZE = 64;
const TRACKING_EM = -0.03;
const LETTER_SPACING = TRACKING_EM * FONT_SIZE;

/** Keep in sync with lib/brand/products.ts (labels; ids are keys). Pearl uses Figma paths via sync-pearl-brand. */
const PRODUCTS = {
  "tonic-agentic": "Tonic Agentic",
  "tonic-cowork": "Tonic Cowork",
};

const fontPath = join(root, "fonts/aspekta/Aspekta-500.otf");
const outPath = join(root, "components/brand/logotype-paths.ts");

const font = opentype.parse(readFileSync(fontPath).buffer);

/**
 * @param {string} text
 * @returns {{ d: string; viewBox: string }}
 */
function outlineWordmark(text) {
  const chars = [...text.toUpperCase()];
  const scale = FONT_SIZE / font.unitsPerEm;
  // opentype.js emits SVG-ready coords (y-up from baseline → negative Y for
  // ascenders). Do not flip — flipping inverts the wordmark in the browser.
  const combined = new opentype.Path();
  let x = 0;

  for (let i = 0; i < chars.length; i++) {
    const glyph = font.charToGlyph(chars[i]);
    const path = glyph.getPath(x, 0, FONT_SIZE);
    for (const cmd of path.commands) {
      combined.commands.push(cmd);
    }
    x += glyph.advanceWidth * scale;
    if (i < chars.length - 1) x += LETTER_SPACING;
  }

  const box = combined.getBoundingBox();
  const pad = FONT_SIZE * 0.04;
  const minX = box.x1 - pad;
  const minY = box.y1 - pad;
  const width = Math.max(box.x2 - box.x1, 1) + pad * 2;
  const height = Math.max(box.y2 - box.y1, 1) + pad * 2;

  return {
    d: combined.toPathData(2),
    viewBox: `${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}`,
  };
}

/** @type {Record<string, { d: string; viewBox: string; label: string }>} */
const paths = {};
for (const [id, label] of Object.entries(PRODUCTS)) {
  const { d, viewBox } = outlineWordmark(label);
  paths[id] = { d, viewBox, label };
}

mkdirSync(dirname(outPath), { recursive: true });

/** @type {Record<string, unknown> | null} */
let pearlEntry = null;
try {
  const existing = readFileSync(outPath, "utf8");
  const pearlMatch = existing.match(/"pearl":\s*(\{[\s\S]*?\n  \})/);
  if (pearlMatch) {
    pearlEntry = JSON.parse(pearlMatch[1]);
  }
} catch {
  /* first run */
}
if (!pearlEntry) {
  console.error(
    "Missing pearl logotype — run pnpm sync:pearl-brand before generate:logotypes",
  );
  process.exit(1);
}

const allPaths = { ...paths, pearl: pearlEntry };

const body = `/* Pearl wordmark: scripts/sync-pearl-brand.mjs. Tonic products: scripts/generate-logotypes.mjs */
import type { ProductId } from "@/lib/brand/products";

export type LogotypeSinglePath = {
  readonly d: string;
  readonly viewBox: string;
  readonly label: string;
};

export type LogotypeMultiPath = {
  readonly paths: readonly {
    readonly d: string;
    readonly evenodd?: true;
  }[];
  readonly viewBox: string;
  readonly label: string;
};

export type LogotypePath = LogotypeSinglePath | LogotypeMultiPath;

export function isLogotypeMultiPath(
  path: LogotypePath,
): path is LogotypeMultiPath {
  return "paths" in path;
}

export const LOGOTYPE_PATHS: Record<ProductId, LogotypePath> = ${JSON.stringify(allPaths, null, 2)} as const;
`;

writeFileSync(outPath, body);
console.log(`Wrote ${outPath}`);
