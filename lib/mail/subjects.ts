/** Stable, non-secret connection name for a mailbox MCP instance. */
export function gmailConnectionSlug(account: {
  readonly id: string;
  readonly emailLabel: string | null;
}): string {
  const email = account.emailLabel?.trim().toLowerCase();
  if (email && /^[a-z0-9.@_+-]+$/i.test(email)) {
    return `gmail_${email.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "")}`;
  }
  return `gmail_${account.id.replace(/-/g, "").slice(0, 12)}`;
}

/**
 * eve connection name for one Google account's Sheets MCP instance.
 * Connection names allow only lowercase letters, digits, and dashes, up to 64 characters.
 */
export function sheetsConnectionSlug(
  account: { readonly id: string; readonly emailLabel: string | null },
  taken: ReadonlySet<string> = new Set(),
): string {
  const dashed = (value: string) =>
    value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const fit = (value: string, max: number) => value.slice(0, max).replace(/-+$/, "");
  const id = dashed(account.id) || "account";
  const label = dashed(account.emailLabel ?? "") || id;
  const name = fit(`sheets-${label}`, 64);
  if (!taken.has(name)) return name;
  const suffix = fit(id, 12);
  let candidate = `${fit(name, 63 - suffix.length)}-${suffix}`;
  for (let n = 2; taken.has(candidate); n++) {
    candidate = `${fit(name, 63 - String(n).length)}-${n}`;
  }
  return candidate;
}

/** Connect subject id for a non-legacy mailbox. */
export function mailboxSubjectId(userId: string, mailboxId: string): string {
  return `${userId}:gmail:${mailboxId}`;
}

/** Connect subject id shared by Gmail, Calendar, Drive, and Workspace APIs. */
export function googleWorkspaceSubjectId(
  userId: string,
  accountId: string,
): string {
  return `${userId}:google:${accountId}`;
}

export function connectionSubjectForGoogleAccount(
  workspaceSubjectId: string,
): { type: "user"; id: string; issuer: string } {
  return {
    type: "user",
    id: workspaceSubjectId,
    issuer: "better-auth",
  };
}

/** True when this subject is the legacy single-grant subject (user id alone). */
export function isLegacyMailboxSubject(
  userId: string,
  subjectId: string,
): boolean {
  return subjectId === userId;
}

/**
 * Build the Connect token subject for a mailbox.
 * Issuer must match lib/eve-auth.ts / connectionSubjectForUser.
 */
export function connectionSubjectForMailbox(
  userId: string,
  subjectId: string,
): { type: "user"; id: string; issuer: string } {
  return {
    type: "user",
    id: isLegacyMailboxSubject(userId, subjectId) ? userId : subjectId,
    issuer: "better-auth",
  };
}
