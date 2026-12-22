"use client";

import {
  createContext,
  memo,
  useContext,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import ReactMarkdown, { type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { fadeLeaf, STREAM_FADE_MS, type StreamFade } from "@/lib/streaming-text-reveal";
import { markdownTextComponents } from "@/components/assistant-ui/elements/markdown-text";

// Standalone markdown renderer for content that lives outside a message part
// (the canvas document viewer). The docs for the markdown-text element are
// explicit: MarkdownText reads its text from the message-part context and has
// no props-driven form, so outside a part you render react-markdown directly
// with the same component mapping. The only overrides are pre/code: the chat
// renderer frames fenced code with a CodeHeader bar and detects blocks through
// MarkdownTextPrimitive's internal PreContext, which is not exported, so here
// pre carries its own rounded frame and a small context flag lets code tell
// blocks from inline spans.

const BlockCodeContext = createContext(false);

type MarkdownElementProps = ComponentPropsWithoutRef<"pre"> & ExtraProps;

const standalonePre = ({ children, className, ...props }: MarkdownElementProps) => (
  <BlockCodeContext.Provider value={true}>
    <pre
      className={cn(
        "aui-md-pre border-border/50 bg-muted/30 my-3 overflow-x-auto rounded-xl border p-3.5 text-[13px] leading-relaxed first:mt-0 last:mb-0",
        className,
      )}
    >
      {children}
    </pre>
  </BlockCodeContext.Provider>
);

type CodeElementProps = ComponentPropsWithoutRef<"code"> & ExtraProps;

const standaloneCode = ({
  className,
  children,
  ...props
}: CodeElementProps) => {
  const isBlock = useContext(BlockCodeContext);
  return (
    <code
      className={cn(
        !isBlock &&
          "aui-md-inline-code bg-muted rounded-md px-1.5 py-0.5 font-mono text-[0.85em]",
        className,
      )}
      {...props}
    >
      {children}
    </code>
  );
};

type Element = NonNullable<ExtraProps["node"]>;

// Only decorate literal prose with known source coordinates. In particular,
// leave link labels intact for citation detection and code intact for copying.
function fadeProse(source: string, base: number, ranges: readonly StreamFade[]) {
  return () => {
    function visit(parent: Pick<Element, "children">) {
      parent.children = parent.children.flatMap<Element["children"][number]>((node) => {
        if (node.type === "element" && !["pre", "code", "a"].includes(node.tagName)) {
          visit(node);
        }
        const offset = node.position?.start.offset;
        if (node.type !== "text" || offset == null || !source.startsWith(node.value, offset)) return node;
        return fadeLeaf(node.value, base + offset, ranges).map(({ text, start, startedAt }) => {
          const leaf = { type: "text" as const, value: text };
          if (startedAt === undefined) return leaf;
          return {
            type: "element" as const,
            tagName: "span",
            properties: { "data-arrival": startedAt, "data-offset": start },
            children: [leaf],
          };
        });
      });
    }
    return visit;
  };
}

function Arrival({ at, children }: { at: number; children: ReactNode }) {
  // Negative delay resumes the exact point on the curve after a remount.
  // Keep it constant across subsequent updates to the same word.
  const [delay] = useState(() => Math.min(0, at - performance.now()));
  return (
    <span className="aui-arrival" style={{ animationDelay: `${delay}ms`, animationDuration: `${STREAM_FADE_MS}ms` }}>
      {children}
    </span>
  );
}

function MarkdownSpan({ node, children, ...props }: ComponentPropsWithoutRef<"span"> & ExtraProps) {
  const at = node?.properties["data-arrival"];
  if (typeof at !== "number") return <span {...props}>{children}</span>;
  return <Arrival key={`${node?.properties["data-offset"]}:${at}`} at={at}>{children}</Arrival>;
}

const standaloneComponents = {
  ...markdownTextComponents,
  span: MarkdownSpan,
  pre: standalonePre,
  code: standaloneCode,
};

export const MarkdownContent = memo(function MarkdownContent({
  text,
  className,
  fades,
  sourceOffset = 0,
}: {
  readonly text: string;
  readonly className?: string;
  readonly fades?: readonly StreamFade[];
  readonly sourceOffset?: number;
  readonly children?: ReactNode;
}) {
  return (
    <div className={cn("aui-md", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={fades?.length ? [fadeProse(text, sourceOffset, fades)] : undefined}
        components={standaloneComponents}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
