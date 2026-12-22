import { MarkdownManager } from "@tiptap/markdown";
import { documentLink } from "@/components/notes/document-format";
import { documentExtensions } from "@/components/notes/document-schema";

const markdown = new MarkdownManager({ extensions: documentExtensions });

describe("document toolbar", () => {
  it("renders tasks after plain bullets and saves checkbox changes as Markdown", () => {
    const doc = markdown.parse("- bcc\n\n- [ ] Gh\n- [x] Done");
    expect(doc.content?.map((node) => node.type)).toEqual(["bulletList", "taskList"]);
    const tasks = doc.content![1]!.content!;
    expect(tasks.map((item) => item.attrs?.checked)).toEqual([false, true]);
    tasks[0]!.attrs!.checked = true;
    expect(markdown.serialize(doc)).toBe("- bcc\n\n- [x] Gh\n- [x] Done");
  });

  it.each([
    "# Heading\n\n## Subtitle\n\n### Section",
    "> Quote with **emphasis**\n\n`index.ts` and [Pearl](https://pearl.diy)",
    "**Bold** *italic* <u>underlined</u> ~~removed~~",
    "1. Plan\n2. Build\n   - 📄 Notes",
    "```ts\nconst flag = a || b;\n// - [ ] not a task\n```",
    "| Name | Info |\n| --- | --- |\n| A | B |",
    "See ![Trail](https://pearl.diy/map.jpg)",
  ])("round-trips the document structure of %s", (source) => {
    const doc = markdown.parse(source);
    expect(markdown.parse(markdown.serialize(doc))).toEqual(doc);
  });

  it("keeps code distinct from links and preserves punctuation", () => {
    const paragraph = markdown.parse("`index.ts` and `a_b || x`").content![0]!;
    expect(paragraph.content?.[0]).toMatchObject({ text: "index.ts", marks: [{ type: "code" }] });
    expect(paragraph.content?.[2]).toMatchObject({ text: "a_b || x", marks: [{ type: "code" }] });
  });

  it("leaves unlinked URLs plain after reopening while keeping explicit links", () => {
    const source = "https://pearl.diy and [Pearl](https://pearl.diy) and <https://pearl.diy>";
    const doc = markdown.parse(source);
    const nodes = doc.content![0]!.content!;
    expect(nodes[0]!.marks).toBeUndefined();
    expect(nodes.filter((node) => node.marks?.some((mark) => mark.type === "link"))).toHaveLength(2);
    expect(markdown.parse(markdown.serialize(doc))).toEqual(doc);
  });

  it("normalizes website links and rejects malformed or unsafe schemes", () => {
    expect(documentLink(" pearl.diy/docs ")).toBe("https://pearl.diy/docs");
    expect(documentLink("mailto:support@pearl.diy")).toBe("mailto:support@pearl.diy");
    expect(documentLink("javascript:alert(1)")).toBeNull();
    expect(documentLink("https://")).toBeNull();
    expect(documentLink("two words")).toBeNull();
  });
});
