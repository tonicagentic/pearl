import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/next";
import { requireApiDocsAccess } from "./require-access";
import { docsPath, docsTree } from "./site";
import "./docs.css";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function ApiDocsLayout({ children }: { children: ReactNode }) {
  await requireApiDocsAccess();

  return (
    <RootProvider theme={{ enabled: false }} search={{ options: { api: `${docsPath}/search` } }}>
      <DocsLayout
        tree={docsTree}
        nav={{ title: "Pearl developer docs", url: docsPath }}
        themeSwitch={{ enabled: false }}
        sidebar={{ prefetch: false }}
        links={[{ text: "OpenAPI JSON", url: `${docsPath}/openapi.json`, external: false }]}
      >
        {children}
      </DocsLayout>
    </RootProvider>
  );
}
