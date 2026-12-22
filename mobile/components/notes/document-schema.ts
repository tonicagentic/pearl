import { getMarkRange, type Editor } from "@tiptap/core";
import { Image } from "@tiptap/extension-image";
import { Link } from "@tiptap/extension-link";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Markdown } from "@tiptap/markdown";
import { StarterKit } from "@tiptap/starter-kit";

import type { DocumentCommand, DocumentFormat } from "./document-format";

// Only imported by the DOM editor. Keep remote image references intact without
// making network requests just because somebody opened a document.
export const documentExtensions = [
  StarterKit.configure({ link: false, trailingNode: false }),
  Link.extend({
    parseMarkdown(token, helpers) {
      // GFM infers links from bare URLs, undoing Remove link on the next load.
      const content = helpers.parseInline(token.tokens ?? []);
      if (token.raw === token.text) return content;
      return helpers.applyMark("link", content, { href: token.href, title: token.title || null });
    },
  }).configure({ openOnClick: false, autolink: false, linkOnPaste: false }),
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { renderWrapper: true } }),
  Image.extend({
    renderHTML({ node }) {
      return ["span", { class: "image-reference" }, node.attrs.alt || "Image"];
    },
  }).configure({ inline: true }),
  Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
];

function listItem(editor: Editor) {
  return editor.isActive("taskItem") ? "taskItem" : "listItem";
}

// iOS often places the caret immediately after a URL. Use the same range
// as extendMarkRange so the toolbar can still edit that link.
function selectedLink(editor: Editor): string | null {
  const { $from, to } = editor.state.selection;
  const type = editor.schema.marks.link;
  const range = getMarkRange($from, type);
  if (!range || range.to < to) return null;
  const node = editor.state.doc.nodeAt(range.from);
  return node ? (type.isInSet(node.marks)?.attrs.href ?? null) : null;
}

export function selectedFormat(editor: Editor): DocumentFormat {
  const active: DocumentCommand[] = [];
  for (const name of [
    "bold",
    "italic",
    "underline",
    "strike",
    "code",
    "blockquote",
    "bulletList",
    "orderedList",
    "taskList",
  ] as const) {
    if (editor.isActive(name)) active.push(name);
  }
  for (const level of [1, 2, 3] as const) {
    if (editor.isActive("heading", { level })) active.push(`h${level}`);
  }
  const item = listItem(editor);
  const { from, to } = editor.state.selection;
  return {
    active,
    selection: editor.state.doc.textBetween(from, to, "\n"),
    link: selectedLink(editor),
    canIndent: editor.can().sinkListItem(item),
    canOutdent: editor.can().liftListItem(item),
  };
}

export function runDocumentCommand(editor: Editor, command: DocumentCommand, url?: string | null) {
  if (command === "blur") return editor.commands.blur();
  const chain = editor.chain().focus();
  switch (command) {
    case "focus":
      return chain.run();
    case "bold":
      return chain.toggleBold().run();
    case "italic":
      return chain.toggleItalic().run();
    case "underline":
      return chain.toggleUnderline().run();
    case "strike":
      return chain.toggleStrike().run();
    case "code":
      return chain.toggleCode().run();
    case "blockquote":
      return chain.toggleBlockquote().run();
    case "h1":
      return chain.toggleHeading({ level: 1 }).run();
    case "h2":
      return chain.toggleHeading({ level: 2 }).run();
    case "h3":
      return chain.toggleHeading({ level: 3 }).run();
    case "bulletList":
      return chain.toggleBulletList().run();
    case "orderedList":
      return chain.toggleOrderedList().run();
    case "taskList":
      return chain.toggleTaskList().run();
    case "indent":
      return chain.sinkListItem(listItem(editor)).run();
    case "outdent":
      return chain.liftListItem(listItem(editor)).run();
    case "link":
      // Selection stays in the editor state while the native URL field has focus.
      if (url === null) return chain.extendMarkRange("link").unsetLink().run();
      if (!url) return chain.run();
      if (editor.state.selection.empty && !selectedLink(editor)) {
        return chain
          .insertContent({
            type: "text",
            text: url,
            marks: [{ type: "link", attrs: { href: url } }],
          })
          .run();
      }
      return chain.extendMarkRange("link").setLink({ href: url }).run();
  }
}
