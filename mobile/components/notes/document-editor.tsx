"use dom";

import { Editor } from "@tiptap/core";
import type { EditorView } from "@tiptap/pm/view";
import { useDOMImperativeHandle, type DOMImperativeFactory, type DOMProps } from "expo/dom";
import { useEffect, useRef, type RefObject } from "react";

import type { DocumentCommand, DocumentFormat } from "./document-format";
import { documentExtensions, runDocumentCommand, selectedFormat } from "./document-schema";
import "./document-editor.css";

export type DocumentEditorRef = DOMImperativeFactory & {
  command: (command: DocumentCommand, url?: string | null) => void;
  replaceSaved: () => void;
};

type Props = {
  ref: RefObject<DocumentEditorRef | null>;
  dom?: DOMProps;
  loadMarkdown: () => Promise<string>;
  foreground: string;
  muted: string;
  onMarkdown: (markdown: string) => Promise<void>;
  onFormat: (format: DocumentFormat) => Promise<void>;
  onEditing: (editing: boolean) => Promise<void>;
  onReady: () => Promise<void>;
  onFailure: () => Promise<void>;
  placeholder?: string;
  /** Linked pages listed after the body, in the same scroll view. */
  subpages?: readonly { id: string; title: string }[];
  onOpenSubpage?: (id: string) => Promise<void>;
  onAddSubpage?: () => Promise<void>;
};

// Tiptap's default checkbox handler calls focus(), which opens the software
// keyboard. In reading mode only update the task, leaving the caret alone.
function toggleReadingTask(view: EditorView, event: Event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "checkbox" || view.hasFocus()) return;
  const item = input.closest("li");
  if (!item?.parentNode) return;
  const index = Array.prototype.indexOf.call(item.parentNode.childNodes, item);
  const pos = view.posAtDOM(item.parentNode, index);
  const node = view.state.doc.nodeAt(pos);
  if (node?.type.name !== "taskItem") return;
  event.stopPropagation();
  view.dispatch(
    view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: input.checked }),
  );
}

export default function DocumentEditor({
  ref, foreground, muted, subpages, onOpenSubpage, onAddSubpage, ...props
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const instance = useRef<Editor | null>(null);
  const initial = useRef(props);

  useDOMImperativeHandle<DOMImperativeFactory>(
    ref,
    () => ({
      replaceSaved() {
        const editor = instance.current;
        if (!editor) return;
        const { doc, selection } = editor.state;
        const top = window.scrollY;
        void initial.current.loadMarkdown().then((markdown) => {
          if (editor.isDestroyed || editor.state.doc !== doc) return;
          editor.chain()
            .setContent(markdown, { contentType: "markdown", emitUpdate: false })
            .setTextSelection({ from: selection.from, to: selection.to })
            .setMeta("addToHistory", false)
            .run();
          window.scrollTo(0, top);
        });
      },
      command(name, url) {
        if (instance.current && typeof name === "string") {
          runDocumentCommand(
            instance.current,
            name as DocumentCommand,
            typeof url === "string" ? url : null,
          );
        }
      },
    }),
    [],
  );

  // One uncontrolled editor per document. Native toolbar, keyboard and
  // autosave updates must never replace the selection or reset scroll.
  useEffect(() => {
    const { loadMarkdown, onFormat, onMarkdown, onEditing, onReady, onFailure, placeholder } = initial.current;
    let lastFormat = "";
    function publishFormat(editor: Editor) {
      if (!editor.isFocused) return;
      const format = selectedFormat(editor);
      const key = JSON.stringify(format);
      if (lastFormat === key) return;
      lastFormat = key;
      void onFormat(format);
    }
    const editor: Editor = new Editor({
      element: root.current!,
      extensions: documentExtensions,
      editable: false,
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": "Document body",
          "data-placeholder": placeholder ?? "Start writing…",
        },
        handleDOMEvents: {
          click: (_, event) => {
            if (event.target instanceof Element && event.target.closest("a")) {
              event.preventDefault();
            }
            return false;
          },
        },
        handlePaste: (_, event) => {
          const data = event.clipboardData;
          if (
            !data ||
            data.types.includes("text/html") ||
            editor.isActive("codeBlock") ||
            editor.isActive("code")
          ) {
            return false;
          }
          const text = data.getData("text/plain");
          if (
            !/^(?:#{1,6} |[-+*>] |\d+\. |```|\|)|\*\*[^*]+\*\*|`[^`]+`|\[.+?\]\(.+?\)/m.test(text)
          )
            return false;
          return editor.commands.insertContent(text, { contentType: "markdown" });
        },
        scrollMargin: 16,
      },
      onFocus: ({ editor }) => {
        void onEditing(true);
        publishFormat(editor);
      },
      onBlur: () => void onEditing(false),
      onUpdate: ({ editor }) => {
        if (editor.isEditable) void onMarkdown(editor.getMarkdown());
      },
      onTransaction: ({ editor, transaction }) => {
        if (transaction.selectionSet || transaction.storedMarksSet || transaction.docChanged) {
          publishFormat(editor);
        }
      },
    });
    const handleCheck = (event: Event) => toggleReadingTask(editor.view, event);
    editor.view.dom.addEventListener("change", handleCheck, true);
    // Pass document text through an action, not injected WebView props:
    // multiline strings and code delimiters must survive the initial load.
    void loadMarkdown()
      .then((markdown) => {
        if (editor.isDestroyed) return;
        editor.commands.setContent(markdown, { contentType: "markdown", emitUpdate: false });
        editor.setEditable(true, false);
        instance.current = editor;
        void onReady();
      })
      .catch(() => {
        if (!editor.isDestroyed) void onFailure();
      });
    const revealCaret = () => {
      if (editor.isFocused) editor.commands.scrollIntoView();
    };
    window.addEventListener("resize", revealCaret);
    return () => {
      window.removeEventListener("resize", revealCaret);
      editor.view.dom.removeEventListener("change", handleCheck, true);
      instance.current = null;
      editor.destroy();
    };
  }, []);

  return (
    <div
      className={subpages ? "document-editor has-subpages" : "document-editor"}
      style={{ color: foreground, "--muted": muted, "--foreground": foreground } as React.CSSProperties}
    >
      <div ref={root} />
      {subpages ? (
        <section className="document-subpages" aria-label="Subpages">
          <div className="document-subpages-header">
            <span>Subpages</span>
            <button
              type="button"
              aria-label="Add subpage"
              onClick={() => void onAddSubpage?.()}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Add
            </button>
          </div>
          {subpages.length === 0 ? (
            <p>No subpages.</p>
          ) : (
            subpages.map((page) => (
              <button
                key={page.id}
                type="button"
                className="document-subpage"
                onClick={() => void onOpenSubpage?.(page.id)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" />
                  <path d="M14 2v4a2 2 0 0 0 2 2h4M8 13h8M8 17h8" />
                </svg>
                <span>{page.title}</span>
              </button>
            ))
          )}
        </section>
      ) : null}
    </div>
  );
}
