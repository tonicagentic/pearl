import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { hasApiDocsAccess } from "@/lib/api-docs/session";

// Layouts can be reused during navigation. Each page also calls this guard.
export const requireApiDocsAccess = cache(async () => {
  if (!(await hasApiDocsAccess(await headers()))) notFound();
});
