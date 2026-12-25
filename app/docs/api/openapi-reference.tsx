"use client";

import { createOpenAPIPage, type OpenAPIPageProps_Spec } from "fumadocs-openapi/ui";
import { operationAnchor } from "@/lib/api-docs/portal";

const OpenAPIPage = createOpenAPIPage({
  playground: { enabled: false },
  generateTypeScriptDefinitions: false,
  components: {
    Layout: ({ operations }) => (
      <div className="flex flex-col gap-24 text-sm @container">
        {operations?.map(({ item, children }) => {
          const anchor = operationAnchor(item.method, item.path);
          return <section key={anchor} id={anchor} className="scroll-mt-24">{children}</section>;
        })}
      </div>
    ),
  },
});

export function OpenApiReference({ document, operations }: {
  document: NonNullable<OpenAPIPageProps_Spec["payload"]["bundled"]>;
  operations: NonNullable<OpenAPIPageProps_Spec["operations"]>;
}) {
  return <OpenAPIPage payload={{ bundled: document }} operations={operations} showTitle showDescription />;
}
