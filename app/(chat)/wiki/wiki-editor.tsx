"use client";

import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect } from "react";
import { Markdown } from "tiptap-markdown";
import type { Editor } from "@tiptap/react";

function getEditorMarkdown(editor: Editor): string {
  const storage = editor.storage as {
    markdown?: { getMarkdown?: () => string };
  };
  return storage.markdown?.getMarkdown?.() ?? "";
}

/** TipTap surface that loads and emits markdown. No raw-source mode. */
export function WikiEditor({
  markdown,
  editable = true,
  onMarkdownChange,
}: {
  readonly markdown: string;
  readonly editable?: boolean;
  readonly onMarkdownChange?: (markdown: string) => void;
}) {
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
      }),
      Placeholder.configure({
        placeholder: "Write documentation…",
      }),
      Markdown.configure({
        html: false,
        transformPastedText: true,
        transformCopiedText: true,
      }),
    ],
    content: markdown,
    editorProps: {
      attributes: {
        class:
          "wiki-editor prose prose-neutral dark:prose-invert max-w-none min-h-[50vh] focus:outline-none text-foreground",
      },
    },
    onUpdate: ({ editor: next }) => {
      const md = getEditorMarkdown(next);
      onMarkdownChange?.(md);
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editable, editor]);

  useEffect(() => {
    if (!editor) return;
    const current = getEditorMarkdown(editor);
    if (current === markdown) return;
    editor.commands.setContent(markdown);
  }, [editor, markdown]);

  return (
    <EditorContent
      className="wiki-editor-root [&_.ProseMirror]:min-h-[50vh] [&_.ProseMirror_p.is-editor-empty:first-child::before]:pointer-events-none [&_.ProseMirror_p.is-editor-empty:first-child::before]:float-left [&_.ProseMirror_p.is-editor-empty:first-child::before]:h-0 [&_.ProseMirror_p.is-editor-empty:first-child::before]:text-muted-foreground [&_.ProseMirror_p.is-editor-empty:first-child::before]:content-[attr(data-placeholder)]"
      editor={editor}
    />
  );
}
