import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { comparisonBarShares } from "../lib/json-render/comparison-bar.ts";
import {
  isCompactTableColumn,
  isNumericTableColumn,
} from "../lib/json-render/table.ts";
import {
  copyableTextFromMessageText,
  inlineSegments,
  parseInlineSpec,
  proseFromMessageText,
  specToReadableText,
} from "../lib/json-render/inline-spec.ts";
import { mediaItems } from "../lib/json-render/sourced-media.ts";

const ROOT_PATCH = '{"op":"add","path":"/root","value":"main"}';
const CARD_PATCH =
  '{"op":"add","path":"/elements/main","value":{"type":"Card","props":{"title":"Revenue"},"children":[]}}';
const BAR_PATCH =
  '{"op":"add","path":"/elements/bar","value":{"type":"ComparisonBar","props":{"leftLabel":"No","leftValue":53.7,"rightLabel":"Yes","rightValue":46.3,"caption":"72% counted"},"children":[]}}';
const CARD_WITH_BAR_PATCH =
  '{"op":"add","path":"/elements/main","value":{"type":"Card","props":{"title":"Prop 40"},"children":["bar"]}}';

describe("parseInlineSpec", () => {
  it("does not render raw patches or empty cards on an interrupted stream", () => {
    const emptyCard = '{"op":"add","path":"/elements/main","value":{"type":"Card","props":{},"children":["photos"]}}';
    for (const end of ['{"op":"a', ROOT_PATCH, `${ROOT_PATCH}\n${emptyCard}`]) {
      assert.deepEqual(inlineSegments(`A lead.\n\`\`\`spec\n${end}`, false), [
        { type: "text", text: "A lead." },
      ]);
    }
    const partial = `A lead.\n\`\`\`spec\n${ROOT_PATCH}\n${CARD_PATCH}\n{"op":"add","path":"/elements/`;
    for (const running of [true, false]) {
      const [lead, card] = inlineSegments(partial, running);
      assert.deepEqual(lead, { type: "text", text: "A lead." });
      assert.equal(card?.type, "spec");
    }
    const code = "Example:\n```json\n{\"key\":1}\n```";
    assert.deepEqual(inlineSegments(code, true), [{ type: "text", text: code }]);
  });

  it("returns prose-only for ordinary replies", () => {
    const result = parseInlineSpec("Just a normal answer.\n\nSecond paragraph.");
    assert.equal(result.hasSpec, false);
    assert.equal(result.spec, null);
    assert.equal(result.segments.length, 1);
    assert.equal(result.segments[0]?.type, "text");
    assert.match(result.prose, /Just a normal answer/);
  });

  it("compiles a fenced spec and keeps surrounding prose", () => {
    const text = [
      "Here is a summary:",
      "```spec",
      ROOT_PATCH,
      CARD_PATCH,
      "```",
      "Want more detail?",
    ].join("\n");

    const result = parseInlineSpec(text);
    assert.equal(result.hasSpec, true);
    assert.equal(result.spec?.root, "main");
    assert.equal(result.spec?.elements.main?.type, "Card");
    assert.deepEqual(
      result.segments.map((segment) => segment.type),
      ["text", "spec", "text"],
    );
    assert.equal(result.prose.includes("```spec"), false);
    assert.match(result.prose, /Here is a summary/);
    assert.match(result.prose, /Want more detail/);
  });

  it("treats bare JSONL patch lines between sentences as one spec", () => {
    const text = [
      "Comparison:",
      ROOT_PATCH,
      CARD_PATCH,
      "Pick a follow-up.",
    ].join("\n");

    const result = parseInlineSpec(text);
    assert.equal(result.hasSpec, true);
    assert.deepEqual(
      result.segments.map((segment) => segment.type),
      ["text", "spec", "text"],
    );
    assert.equal(result.segments.filter((s) => s.type === "spec").length, 1);
  });

  it("compiles a ComparisonBar inside a Card scoreboard", () => {
    const text = [
      "No is leading:",
      "```spec",
      ROOT_PATCH,
      CARD_WITH_BAR_PATCH,
      BAR_PATCH,
      "```",
    ].join("\n");

    const result = parseInlineSpec(text);
    assert.equal(result.hasSpec, true);
    assert.equal(result.spec?.elements.main?.type, "Card");
    assert.equal(result.spec?.elements.bar?.type, "ComparisonBar");
    assert.deepEqual(result.spec?.elements.bar?.props, {
      leftLabel: "No",
      leftValue: 53.7,
      rightLabel: "Yes",
      rightValue: 46.3,
      caption: "72% counted",
    });
  });

  it("keeps an incomplete trailing patch buffered while streaming", () => {
    const partial = [
      "Building the card:",
      "```spec",
      ROOT_PATCH,
      '{"op":"add","path":"/elements/main","value":{"type":"Card"',
    ].join("\n");

    const streaming = parseInlineSpec(partial, { complete: false });
    assert.equal(streaming.hasSpec, true);
    assert.equal(streaming.spec?.root, "main");
    assert.equal(streaming.spec?.elements.main, undefined);
    assert.equal(
      streaming.prose.includes('"op":"add"'),
      false,
      "incomplete patch must not leak into prose",
    );

    const settled = parseInlineSpec(
      `${partial},"props":{"title":"X"},"children":[]}}\n\`\`\`\nDone.`,
      { complete: true },
    );
    assert.equal(settled.spec?.elements.main?.type, "Card");
    assert.match(settled.prose, /Done/);
  });

  it("flags specPending while a spec fence streams before /root arrives", () => {
    const partial = [
      "Here is your weather:",
      "```spec",
      '{"op":"add","path":"/elements/main","value":{"type":"Card"',
    ].join("\n");

    const streaming = parseInlineSpec(partial, { complete: false });
    assert.equal(streaming.hasSpec, false);
    assert.equal(streaming.specPending, true);
    assert.deepEqual(
      streaming.segments.map((s) => s.type),
      ["text", "spec-pending"],
    );
    assert.equal(streaming.prose, "Here is your weather:");
  });

  it("flushes normal trailing prose lines eagerly when streaming", () => {
    const streaming = parseInlineSpec("First line.\nTrailing sentence in progress", {
      complete: false,
    });
    assert.equal(streaming.hasSpec, false);
    assert.equal(streaming.specPending, false);
    assert.match(streaming.prose, /Trailing sentence in progress/);
  });

  it("compiles multiple fenced specs independently with interleaved prose", () => {
    const text = [
      "Intro",
      "```spec",
      ROOT_PATCH,
      CARD_PATCH,
      "```",
      "Middle note",
      "```spec",
      ROOT_PATCH,
      CARD_WITH_BAR_PATCH,
      BAR_PATCH,
      "```",
      "Outro",
    ].join("\n");

    const parsed = parseInlineSpec(text);
    assert.equal(parsed.hasSpec, true);
    assert.deepEqual(
      parsed.segments.map((s) => s.type),
      ["text", "spec", "text", "spec", "text"],
    );
    const specs = parsed.segments.filter((s) => s.type === "spec");
    assert.equal(specs.length, 2);
    assert.equal(specs[0]?.spec.elements.main?.props?.title, "Revenue");
    assert.equal(specs[1]?.spec.elements.main?.props?.title, "Prop 40");
  });
});

describe("sourced media", () => {
  it("requires both HTTPS URLs before loading, preserving readable text on failure", () => {
    const image = "https://cdn.example.com/poster.jpg";
    const imageSource = "https://example.com/film";
    const item = { title: "Film", description: "A debut.", image, imageSource };
    const items = [
      null, {}, "bad", { ...item, imageSource: undefined },
      { ...item, imageSource: "javascript:alert(1)" },
      { ...item, image: "http://example.com/poster.jpg" },
      { ...item, image: "https://user:pass@example.com/x" },
      { ...item, image: undefined }, item,
    ];
    assert.deepEqual(mediaItems("IllustratedRows", items).map((row) => row.image),
      [null, null, null, null, null, image]);
    assert.deepEqual(mediaItems("PhotoStrip", [item, { ...item, alt: "" }]), []);
    assert.deepEqual(mediaItems("PhotoStrip", null), []);
    const copy = specToReadableText({
      root: "rows",
      elements: {
        rows: { type: "IllustratedRows", props: { title: "Films", items: items.slice(0, 5) } },
      },
    });
    assert.match(copy, /^Films\n- Film: A debut\./);
    assert.doesNotMatch(copy, /javascript:|poster\.jpg/);
  });
});

describe("proseFromMessageText & copyableTextFromMessageText", () => {
  it("strips fences for clipboard prose-only copy", () => {
    const prose = proseFromMessageText(
      `Intro\n\`\`\`spec\n${ROOT_PATCH}\n${CARD_PATCH}\n\`\`\`\nOutro`,
    );
    assert.equal(prose.includes("spec"), false);
    assert.match(prose, /Intro/);
    assert.match(prose, /Outro/);
  });

  it("serializes card content for copyableTextFromMessageText", () => {
    const copied = copyableTextFromMessageText(
      `\`\`\`spec\n${ROOT_PATCH}\n${CARD_PATCH}\n\`\`\``,
    );
    assert.equal(copied, "Revenue");
  });

  it("keeps the full readable entry when there is no surrounding prose or photo", () => {
    const text = [
      "```spec",
      ROOT_PATCH,
      JSON.stringify({
        op: "add", path: "/elements/main",
        value: { type: "Card", props: {}, children: ["entry"] },
      }),
      JSON.stringify({
        op: "add", path: "/elements/entry",
        value: {
          type: "Encyclopedia",
          props: {
            title: "Malcolm Todd",
            lead: "Los Angeles singer-songwriter.",
            image: null,
            infobox: [{ label: "Breakout single", value: "Roommates" }],
            sections: [{ heading: "Where to start", body: "Try “Roommates.”" }],
          },
          children: [],
        },
      }),
      "```",
    ].join("\n");
    const streaming = parseInlineSpec(text.slice(0, -3), { complete: false });
    const settled = parseInlineSpec(text);
    assert.deepEqual(streaming.segments.map((segment) => segment.type), ["spec"]);
    assert.deepEqual(streaming.spec, settled.spec);
    assert.equal(
      copyableTextFromMessageText(text),
      "Malcolm Todd\nLos Angeles singer-songwriter.\nBreakout single: Roommates\nWhere to start\nTry “Roommates.”",
    );
  });
});

describe("comparisonBarShares", () => {
  it("normalizes percents that already sum to 100", () => {
    assert.deepEqual(comparisonBarShares(53.7, 46.3), {
      left: 53.7,
      right: 46.3,
    });
  });

  it("splits zero totals evenly", () => {
    assert.deepEqual(comparisonBarShares(0, 0), { left: 50, right: 50 });
  });

  it("scales raw shares to 100", () => {
    assert.deepEqual(comparisonBarShares(2, 1), {
      left: (2 / 3) * 100,
      right: (1 / 3) * 100,
    });
  });
});

describe("table column helpers", () => {
  const columns = ["Metro area", "Unaffiliated"] as const;
  const rows = [
    ["Seattle", "44%"],
    ["Portland, OR", "44%"],
    ["San Francisco", "42%"],
  ] as const;

  it("marks percent columns numeric and label columns not", () => {
    assert.equal(isNumericTableColumn(rows, 0), false);
    assert.equal(isNumericTableColumn(rows, 1), true);
  });

  it("treats short metro rows as compact", () => {
    assert.equal(isCompactTableColumn(columns[0], rows, 0), true);
    assert.equal(isCompactTableColumn(columns[1], rows, 1), true);
  });

  it("accepts money and plain numbers as numeric", () => {
    assert.equal(isNumericTableColumn([["$12"], ["1,240"], ["3.2"]], 0), true);
    assert.equal(isNumericTableColumn([["n/a"], ["12"]], 0), false);
  });
});

