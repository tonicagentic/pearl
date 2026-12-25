type DocsEnv = {
  NODE_ENV?: string;
  VERCEL?: string;
  PEARL_API_DOCS_EMAILS?: string;
  PEARL_API_DOCS_LOCAL?: string;
};

type DocsUser = {
  email: string;
  emailVerified: boolean;
  isAnonymous?: boolean | null;
};

export async function canReadApiDocs(
  headers: Headers,
  env: DocsEnv,
  readUser: (headers: Headers) => Promise<DocsUser | null>,
): Promise<boolean> {
  if (env.NODE_ENV === "development" && !env.VERCEL && env.PEARL_API_DOCS_LOCAL === "1") {
    const host = headers.get("host") ?? "";
    if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) return true;
  }
  const emails = new Set((env.PEARL_API_DOCS_EMAILS ?? "").toLowerCase().split(",").map(value => value.trim()).filter(Boolean));
  if (!emails.size) return false;
  try {
    const user = await readUser(headers);
    return Boolean(user?.emailVerified && !user.isAnonymous && emails.has(user.email.toLowerCase()));
  } catch {
    return false;
  }
}
