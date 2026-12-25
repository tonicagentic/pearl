import { auth } from "@/lib/auth";
import { canReadApiDocs } from "./access";

export function hasApiDocsAccess(headers: Headers) {
  return canReadApiDocs(headers, process.env, async incoming =>
    (await auth.api.getSession({
      headers: incoming,
      query: { disableCookieCache: true },
    }))?.user ?? null,
  );
}
