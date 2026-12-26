import type { MDXComponents } from "mdx/types";
import components from "fumadocs-ui/mdx";
import { isValidElement, type ComponentPropsWithoutRef } from "react";
import { MermaidDiagram } from "@/app/docs/api/mermaid-diagram";

function Pre(props: ComponentPropsWithoutRef<"pre">) {
  const { children } = props;
  if (
    isValidElement<{ className?: string; children?: unknown }>(children) &&
    children.type === "code" &&
    children.props.className?.split(/\s+/).includes("language-mermaid") &&
    typeof children.props.children === "string"
  ) {
    return <MermaidDiagram code={children.props.children} />;
  }
  return <components.pre {...props} />;
}

const mdxComponents: MDXComponents = { ...components, pre: Pre };

export function useMDXComponents(): MDXComponents {
  return mdxComponents;
}
