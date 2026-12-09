import { isGmailMockEnabled } from "@/lib/agent/gmail-mock";

/** True when the active eve session is a Better Auth end-user principal. */
export function isBetterAuthUserPrincipal(
  auth: { readonly principalType?: string; readonly issuer?: string } | null | undefined,
): boolean {
  return auth?.principalType === "user" && auth.issuer === "better-auth";
}

/**
 * Gmail tools normally require Better Auth. Under GMAIL_MOCK=1 (dev/eval),
 * any principal with an id may use the fixture mailbox.
 */
export function canAccessGmail(
  auth:
    | {
        readonly principalType?: string;
        readonly issuer?: string;
        readonly principalId?: string;
      }
    | null
    | undefined,
): auth is {
  readonly principalType?: string;
  readonly issuer?: string;
  readonly principalId: string;
} {
  if (!auth?.principalId) return false;
  if (isGmailMockEnabled()) return true;
  return isBetterAuthUserPrincipal(auth);
}
