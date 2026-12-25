"use client";

import { createOpenAPIPage, type OpenAPIPageProps_Spec } from "fumadocs-openapi/ui";

const OpenAPIPage = createOpenAPIPage({
  playground: { enabled: false },
  generateTypeScriptDefinitions: false,
});

export function OpenApiReference({ document, operations }: {
  document: NonNullable<OpenAPIPageProps_Spec["payload"]["bundled"]>;
  operations: NonNullable<OpenAPIPageProps_Spec["operations"]>;
}) {
  return <OpenAPIPage payload={{ bundled: document }} operations={operations} showTitle showDescription />;
}
