"use client";

import dynamic from "next/dynamic";

const MermaidBlock = dynamic(
  () => import("@/components/assistant-ui/elements/mermaid-block").then((module) => module.MermaidBlock),
  { ssr: false, loading: () => <p role="status">Rendering diagram…</p> },
);

export function MermaidDiagram({ code }: { code: string }) {
  return (
    <figure className="not-prose my-6">
      <MermaidBlock code={code} className="bg-white text-black" />
    </figure>
  );
}
