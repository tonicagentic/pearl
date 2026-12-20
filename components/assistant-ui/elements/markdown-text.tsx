"use client";

import "@assistant-ui/react-markdown/styles/dot.css";

import {
  type CodeHeaderProps,
  MarkdownTextPrimitive,
  unstable_memoizeMarkdownComponents as memoizeMarkdownComponents,
  useIsMarkdownCodeBlock,
} from "@assistant-ui/react-markdown";
import remarkGfm from "remark-gfm";
import {
  Children,
  type ComponentPropsWithoutRef,
  type FC,
  isValidElement,
  memo,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { TextMessagePartProps } from "@assistant-ui/react";
import { CheckIcon, CopyIcon, FileIcon } from "@/components/ui/icons";

import { TooltipIconButton } from "@/components/assistant-ui/elements/tooltip-icon-button";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import {
  FilePreviewCard,
  isFilePreviewCardElement,
} from "@/components/assistant-ui/elements/file-preview-card";
import {
  DriveFileCard,
  isDriveFileCardElement,
} from "@/components/assistant-ui/elements/drive-file-card";
import { parseDriveFileIdFromUrl } from "@/lib/drive/file-ref";
import { WorkspaceFileLink } from "@/components/assistant-ui/elements/workspace-file-link";
import {
  WorkspaceSvgPreview,
  isWorkspaceSvgPath,
} from "@/components/assistant-ui/elements/workspace-svg-preview";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";

const MermaidBlock = dynamic(
  () =>
    import("@/components/assistant-ui/elements/mermaid-block").then(
      (m) => m.MermaidBlock,
    ),
  { ssr: false },
);
import {
  CitationChip,
  childrenToPlainText,
  isCitationLabel,
  wrapCitationClaims,
} from "@/components/assistant-ui/elements/citation";
import { useOptionalCanvas } from "@/components/assistant-ui/elements/canvas-context";

type MarkdownTextProps = Partial<TextMessagePartProps> & {
  components?: Parameters<typeof memoizeMarkdownComponents>[0];
};

/** http(s) links open in the canvas sidebar browser when available. */
function CanvasHttpLink({
  href,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<"a"> & { readonly href: string }) {
  const canvas = useOptionalCanvas();
  return (
    <a
      className={cn(
        "aui-md-a text-primary hover:text-primary/80 underline underline-offset-2",
        className,
      )}
      href={href}
      {...props}
      target={canvas ? undefined : "_blank"}
      rel={canvas ? undefined : "noreferrer"}
      onClick={(event) => {
        if (!canvas) return;
        event.preventDefault();
        canvas.openBrowserUrl(href);
      }}
    >
      {children}
    </a>
  );
}

const useShallowStable = <T extends Record<string, unknown> | undefined>(
  value: T,
): T => {
  const ref = useRef(value);
  if (value !== ref.current) {
    const prev = ref.current;
    const stable =
      value !== undefined &&
      prev !== undefined &&
      Object.keys(prev).length === Object.keys(value).length &&
      Object.keys(value).every((key) => prev[key] === value[key]);
    if (!stable) ref.current = value;
  }
  return ref.current;
};

const MarkdownTextImpl: FC<MarkdownTextProps> = ({ components }) => {
  const stableComponents = useShallowStable(components);
  const markdownComponents = useMemo(() => {
    if (!stableComponents) return defaultComponents;
    return {
      ...defaultComponents,
      ...memoizeMarkdownComponents(stableComponents),
    };
  }, [stableComponents]);

  return (
    <MarkdownTextPrimitive
      remarkPlugins={[remarkGfm]}
      className="aui-md"
      components={markdownComponents}
      defer
    />
  );
};

export const MarkdownText = memo(MarkdownTextImpl);

// Wraps a referenced file path so clicking opens it on the canvas (the
// content resolves from the chat's saved files; canvas-context openPath).
const FilePathLink: FC<{ path: string; children: ReactNode }> = ({
  path,
  children,
}) => {
  return (
    <WorkspaceFileLink
      path={path}
      className="group/path relative inline-flex max-w-full items-baseline align-baseline"
    >
      {children}
      <FileIcon
        aria-hidden
        className="text-muted-foreground/0 group-hover/path:text-muted-foreground/70 ms-1 inline-block size-3 shrink-0 self-center transition-colors"
      />
    </WorkspaceFileLink>
  );
};

const CodeHeader: FC<CodeHeaderProps> = ({ language, code }) => {
  const { isCopied, copyToClipboard } = useCopyToClipboard();
  const onCopy = () => {
    if (!code || isCopied) return;
    copyToClipboard(code);
  };

  return (
    <div className="aui-code-header-root border-border/50 bg-muted/50 mt-3 flex items-center justify-between rounded-t-xl border border-b-0 px-3.5 py-1.5 text-xs">
      <span className="aui-code-header-language text-muted-foreground font-medium lowercase">
        {language}
      </span>
      <TooltipIconButton tooltip="Copy" onClick={onCopy}>
        {!isCopied && (
          <CopyIcon className="animate-in zoom-in-75 fade-in duration-150" />
        )}
        {isCopied && (
          <CheckIcon className="animate-in zoom-in-50 fade-in duration-200 ease-out" />
        )}
      </TooltipIconButton>
    </div>
  );
};

const defaultComponents = memoizeMarkdownComponents({
  h1: ({ className, ...props }) => (
    <h1
      className={cn(
        "aui-md-h1 mt-6 mb-2.5 scroll-m-20 text-lg font-semibold tracking-tight first:mt-0 last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h2: ({ className, ...props }) => (
    <h2
      className={cn(
        "aui-md-h2 mt-5 mb-2 scroll-m-20 text-[16.5px] font-semibold tracking-tight first:mt-0 last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h3: ({ className, ...props }) => (
    <h3
      className={cn(
        "aui-md-h3 mt-4 mb-1.5 scroll-m-20 text-[15.5px] font-semibold first:mt-0 last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h4: ({ className, ...props }) => (
    <h4
      className={cn(
        "aui-md-h4 mt-3.5 mb-1 scroll-m-20 text-[15px] font-medium first:mt-0 last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h5: ({ className, ...props }) => (
    <h5
      className={cn(
        "aui-md-h5 mt-3 mb-1 text-[15px] font-semibold first:mt-0 last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  h6: ({ className, ...props }) => (
    <h6
      className={cn(
        "aui-md-h6 mt-3 mb-1 text-[15px] font-medium first:mt-0 last:mb-0",
        className,
      )}
      {...props}
    />
  ),
  p: ({ className, children, ...props }) => {
    const kids = Children.toArray(children);
    const hasCard = kids.some(
      (child) =>
        isValidElement(child) &&
        (child.type === FilePreviewCard ||
          isFilePreviewCardElement(child) ||
          child.type === DriveFileCard ||
          isDriveFileCardElement(child) ||
          child.type === WorkspaceSvgPreview),
    );
    const Comp = hasCard ? "div" : "p";
    return (
      <Comp
        className={cn(
          "aui-md-p my-3 text-[15px] leading-6 first:mt-0 last:mb-0",
          hasCard && "flex flex-col gap-2",
          className,
        )}
        {...props}
      >
        {hasCard ? children : wrapCitationClaims(children)}
      </Comp>
    );
  },
  a: function MarkdownLink({ className, children, ...props }) {
    // The agent links referenced files with the file:// scheme (see
    // agent/instructions.md) so the reader can open them on the canvas,
    // like the artifact card. Other links stay ordinary hyperlinks.
    const href = typeof props.href === "string" ? props.href : undefined;
    const label = childrenToPlainText(children);
    const title =
      typeof props.title === "string" && props.title.trim().length > 0
        ? props.title.trim()
        : undefined;

    // Numbered research citations: [1](https://…) → compact inline chip.
    if (
      href &&
      /^https?:\/\//i.test(href) &&
      isCitationLabel(label)
    ) {
      return (
        <CitationChip
          index={label}
          href={href}
          title={title}
          className={className}
        />
      );
    }

    if (href?.startsWith("file://")) {
      const path = decodeURIComponent(href.slice("file://".length));
      if (isWorkspaceSvgPath(path)) {
        return (
          <WorkspaceSvgPreview
            path={path}
            label={label || path}
            className={className}
          />
        );
      }
      return <FilePreviewCard path={path} className={className} />;
    }
    if (href && /^https?:\/\//i.test(href)) {
      const driveFileId = parseDriveFileIdFromUrl(href);
      if (driveFileId) {
        return (
          <DriveFileCard
            fileId={driveFileId}
            label={label || undefined}
            className={className}
          />
        );
      }
      return (
        <CanvasHttpLink href={href} className={className} {...props}>
          {children}
        </CanvasHttpLink>
      );
    }
    return (
      <a
        className={cn(
          "aui-md-a text-primary hover:text-primary/80 underline underline-offset-2",
          className,
        )}
        {...props}
      >
        {children}
      </a>
    );
  },
  blockquote: ({ className, ...props }) => (
    <blockquote
      className={cn(
        "aui-md-blockquote border-muted-foreground/30 text-muted-foreground my-3 border-s-2 ps-4",
        className,
      )}
      {...props}
    />
  ),
  ul: ({ className, ...props }) => (
    <ul
      className={cn(
        "aui-md-ul marker:text-foreground/50 my-3 ms-5 list-disc text-[15px] leading-6 [&>li]:mt-1.5",
        className,
      )}
      {...props}
    />
  ),
  ol: ({ className, ...props }) => (
    <ol
      className={cn(
        "aui-md-ol marker:text-foreground/50 my-3 ms-5 list-decimal text-[15px] leading-6 [&>li]:mt-1.5",
        className,
      )}
      {...props}
    />
  ),
  hr: ({ className, ...props }) => (
    <hr
      className={cn("aui-md-hr border-muted-foreground/20 my-3", className)}
      {...props}
    />
  ),
  table: ({ className, ...props }) => (
    <div className="aui-md-table-wrapper my-3 overflow-x-auto">
      <table
        className={cn(
          "aui-md-table w-full border-separate border-spacing-0",
          className,
        )}
        {...props}
      />
    </div>
  ),
  th: ({ className, ...props }) => (
    <th
      className={cn(
        "aui-md-th bg-muted px-3 py-1.5 text-start font-medium first:rounded-ss-lg last:rounded-se-lg [[align=center]]:text-center [[align=right]]:text-right",
        className,
      )}
      {...props}
    />
  ),
  td: ({ className, ...props }) => (
    <td
      className={cn(
        "aui-md-td border-muted-foreground/20 border-s border-b px-3 py-1.5 text-start last:border-e [[align=center]]:text-center [[align=right]]:text-right",
        className,
      )}
      {...props}
    />
  ),
  tr: ({ className, ...props }) => (
    <tr
      className={cn(
        "aui-md-tr m-0 border-b p-0 first:border-t [&:last-child>td:first-child]:rounded-es-lg [&:last-child>td:last-child]:rounded-ee-lg",
        className,
      )}
      {...props}
    />
  ),
  li: ({ className, children, ...props }) => (
    <li className={cn("aui-md-li text-[15px] leading-6", className)} {...props}>
      {wrapCitationClaims(children)}
    </li>
  ),
  strong: ({ className, ...props }) => (
    <strong
      className={cn("aui-md-strong font-semibold text-foreground", className)}
      {...props}
    />
  ),
  sup: ({ className, ...props }) => (
    <sup
      className={cn("aui-md-sup [&>a]:text-xs [&>a]:no-underline", className)}
      {...props}
    />
  ),
  pre: ({ className, children, ...props }) => {
    const mermaidCode = extractMermaidCode(children);
    if (mermaidCode !== null) {
      return <MermaidBlock code={mermaidCode} className="my-3" />;
    }
    return (
      <pre
        className={cn(
          "aui-md-pre border-border/50 bg-muted/30 overflow-x-auto rounded-t-none rounded-b-xl border border-t-0 p-3.5 text-[13px] leading-relaxed",
          className,
        )}
        {...props}
      >
        {children}
      </pre>
    );
  },
  code: function Code({ className, ...props }) {
    const isCodeBlock = useIsMarkdownCodeBlock();
    // A referenced file path in backticks opens on the canvas, like the
    // artifact card. Conservative heuristic: segments joined by slashes with
    // a short extension, or a bare markdown/text file — other inline code
    // (commands, values) stays plain.
    const text =
      typeof props.children === "string" ? props.children : undefined;
    const isFilePath =
      !isCodeBlock &&
      text !== undefined &&
      /^[\w@.-]+(\/[\w@.-]+)*\.(mdx?|txt|tsx?|jsx?|json|csv|html?|svg|mmd|scene\.json)$/i.test(
        text,
      );
    if (isFilePath && text) {
      return (
        <FilePathLink path={text}>
          <code
            className={cn(
              "aui-md-inline-code bg-muted rounded-md px-1.5 py-0.5 font-mono text-[0.85em]",
              className,
            )}
            {...props}
          />
        </FilePathLink>
      );
    }
    return (
      <code
        className={cn(
          !isCodeBlock &&
            "aui-md-inline-code bg-muted rounded-md px-1.5 py-0.5 font-mono text-[0.85em]",
          className,
        )}
        {...props}
      />
    );
  },
  CodeHeader,
});

// The default element renderers, exported for standalone markdown rendering
// (the docs: outside a message part, render react-markdown directly with the
// same components so surfaces stay visually identical).
export const markdownTextComponents = defaultComponents;

function extractMermaidCode(children: ReactNode): string | null {
  const child = Array.isArray(children) ? children[0] : children;
  if (!isValidElement(child)) return null;
  const props = child.props as ComponentPropsWithoutRef<"code"> & {
    className?: string;
  };
  const className = props.className ?? "";
  if (!/\blanguage-mermaid\b/.test(className)) return null;
  if (typeof props.children === "string") return props.children;
  if (Array.isArray(props.children)) {
    return props.children.map(String).join("");
  }
  return props.children != null ? String(props.children) : null;
}
