import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  LOGOTYPE_PATHS,
  isLogotypeMultiPath,
} from "@/components/brand/logotype-paths";
import { PEARL_SYMBOL, PEARL_WORDMARK } from "@/lib/brand/pearl-paths";

test("Pearl symbol and wordmark paths match Figma exports", () => {
  assert.equal(PEARL_SYMBOL.viewBox, "0 0 414 414");
  assert.match(PEARL_SYMBOL.d, /^M191\.585/);
  assert.equal(PEARL_WORDMARK.viewBox, "0 0 298.827 72");
  assert.equal(PEARL_WORDMARK.paths.length, 5);
  assert.equal(PEARL_WORDMARK.paths.filter((p) => p.evenodd).length, 4);
});

test("LOGOTYPE_PATHS pearl uses multi-path lifted-L wordmark", () => {
  const pearl = LOGOTYPE_PATHS.pearl;
  assert.ok(isLogotypeMultiPath(pearl));
  assert.equal(pearl.paths.length, PEARL_WORDMARK.paths.length);
  assert.equal(pearl.viewBox, PEARL_WORDMARK.viewBox);
});

test("Pearl wordmark SSR markup includes every letter path", () => {
  const pearl = LOGOTYPE_PATHS.pearl;
  assert.ok(isLogotypeMultiPath(pearl));
  const svg = renderToStaticMarkup(
    createElement(
      "svg",
      { viewBox: pearl.viewBox, xmlns: "http://www.w3.org/2000/svg" },
      pearl.paths.map((letter, index) =>
        createElement("path", {
          key: index,
          d: letter.d,
          fill: "currentColor",
          fillRule: letter.evenodd ? "evenodd" : undefined,
        }),
      ),
    ),
  );
  assert.equal(svg.match(/<path/g)?.length, 5);
  for (const letter of pearl.paths) {
    assert.ok(svg.includes(`d="${letter.d}"`));
  }
});

test("deployed PearlIcon sources reference the shared symbol path", () => {
  const web = readFileSync(
    join(process.cwd(), "components/icons.tsx"),
    "utf8",
  );
  const mobile = readFileSync(
    join(process.cwd(), "mobile/components/pearl-icon.tsx"),
    "utf8",
  );
  assert.ok(web.includes("PEARL_SYMBOL"));
  assert.ok(mobile.includes("PEARL_SYMBOL"));
  assert.doesNotMatch(web, /91 98/);
  assert.doesNotMatch(mobile, /91 98/);
});