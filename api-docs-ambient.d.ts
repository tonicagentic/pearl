/// <reference types="mdx" />

declare module "*.mdx" {
  export const structuredData: import("fumadocs-core/mdx-plugins/remark-structure").StructuredData;
}
