import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildSearchSnippet,
  escapeLikePattern,
  rankSearchResults,
} from "../lib/search/global-search.ts";
import { mobileQuoteHref } from "../lib/search/quote-href.ts";

describe("global-search helpers", () => {
  it("routes a quote to its exact profile item on mobile", () => {
    assert.equal(mobileQuoteHref("q/1 & 2"), "/settings/quotes?item=q%2F1%20%26%202");
  });

  it("escapes LIKE wildcards literally", () => {
    assert.equal(
      escapeLikePattern("100% tax_rate\\2026"),
      "100\\% tax\\_rate\\\\2026",
    );
  });

  it("centers snippet around match with ellipses", () => {
    const body =
      "A very long opening paragraph about general planning before mentioning quarterly estimated taxes and how to file them cleanly on time.";
    const snippet = buildSearchSnippet(body, "estimated taxes", 70);
    assert.ok(snippet);
    assert.ok(snippet.includes("estimated taxes"));
    assert.ok(snippet.startsWith("…"));
  });

  it("ranks exact and prefix title matches ahead of body-only matches", () => {
    const ranked = rankSearchResults(
      [
        {
          kind: "note",
          id: "1",
          title: "Meeting notes",
          snippet: "Discussed tax strategy",
          href: "/library/notes/1",
          mobileHref: "/notes/1",
          updatedAt: "2026-12-10T10:00:00.000Z",
        },
        {
          kind: "project",
          id: "2",
          title: "Tax",
          snippet: null,
          href: "/projects/2",
          mobileHref: "/projects/2",
          updatedAt: "2026-12-01T10:00:00.000Z",
        },
        {
          kind: "goal",
          id: "3",
          title: "Tax prep 2026",
          snippet: null,
          href: "/goals/3",
          mobileHref: "/goals/3",
          updatedAt: "2026-12-05T10:00:00.000Z",
        },
      ],
      "tax",
      10,
    );

    assert.deepEqual(
      ranked.map((r) => r.id),
      ["2", "3", "1"],
    );
  });
});
