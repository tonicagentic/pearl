import {
  getTokenResponse,
  NoValidTokenError,
  UserAuthorizationRequiredError,
  type ConnectTokenResponse,
} from "@vercel/connect";
import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import {
  connectionSubjectForUser,
  GOOGLE_WORKSPACE_CONNECTION_IDS,
  googleWorkspaceConfiguration,
  legacyConnectionConfiguration,
  type GoogleWorkspaceConnectionId,
} from "@/lib/connections/catalog";
import {
  connectionTokenParams,
  googleWorkspaceTokenParams,
} from "@/lib/connections/oauth-scopes";
import { accountLabelFromToken } from "@/lib/connections/status";
import { db } from "@/lib/db/client";
import {
  googleAccount,
  type GoogleAccountRow,
} from "@/lib/db/schema";
import { ensureLegacyMailAccount } from "@/lib/mail/accounts";
import {
  connectionSubjectForGoogleAccount,
  connectionSubjectForMailbox,
  googleWorkspaceSubjectId,
} from "@/lib/mail/subjects";

export type GoogleAccountStatus =
  | "connected"
  | "legacy"
  | "not-connected"
  | "unavailable"
  | "unknown";

export type GoogleAccountSummary = {
  readonly id: string;
  readonly emailLabel: string | null;
  readonly nickname: string | null;
  readonly status: GoogleAccountStatus;
  readonly detail: string;
  readonly legacyConnectionIds: readonly GoogleWorkspaceConnectionId[];
};

function normalizedEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized && normalized.includes("@") ? normalized : null;
}

function isMissingGrant(error: unknown): boolean {
  return (
    error instanceof UserAuthorizationRequiredError ||
    error instanceof NoValidTokenError
  );
}

async function googleEmailFromToken(
  token: ConnectTokenResponse,
  fallback: string | null,
): Promise<string | null> {
  const label = accountLabelFromToken(token) ?? fallback;
  if (normalizedEmail(label)) return label;
  try {
    const { getGmailProfileEmail } = await import("@/lib/agent/gmail-api");
    return await getGmailProfileEmail(token.token);
  } catch {
    return fallback;
  }
}

export async function listGoogleAccounts(
  userId: string,
): Promise<readonly GoogleAccountRow[]> {
  return db
    .select()
    .from(googleAccount)
    .where(eq(googleAccount.userId, userId))
    .orderBy(asc(googleAccount.createdAt));
}

export async function getGoogleAccountForUser(
  userId: string,
  accountId: string,
): Promise<GoogleAccountRow | null> {
  const rows = await db
    .select()
    .from(googleAccount)
    .where(
      and(
        eq(googleAccount.userId, userId),
        eq(googleAccount.id, accountId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function createGoogleAccount(
  userId: string,
): Promise<GoogleAccountRow> {
  const id = randomUUID();
  const subjectId = googleWorkspaceSubjectId(userId, id);
  const [row] = await db
    .insert(googleAccount)
    .values({
      id,
      userId,
      subjectId,
      workspaceSubjectId: subjectId,
      emailLabel: null,
    })
    .returning();
  if (!row) throw new Error("Could not create Google account.");
  return row;
}

export async function updateGoogleAccountLabel(
  userId: string,
  accountId: string,
  emailLabel: string | null,
): Promise<void> {
  await db
    .update(googleAccount)
    .set({ emailLabel, updatedAt: new Date() })
    .where(
      and(
        eq(googleAccount.userId, userId),
        eq(googleAccount.id, accountId),
      ),
    );
}

export async function updateGoogleAccountNickname(
  userId: string,
  accountId: string,
  nickname: string | null,
): Promise<void> {
  await db
    .update(googleAccount)
    .set({ nickname: nickname?.trim() || null, updatedAt: new Date() })
    .where(
      and(
        eq(googleAccount.userId, userId),
        eq(googleAccount.id, accountId),
      ),
    );
}

export async function deleteGoogleAccount(
  userId: string,
  accountId: string,
): Promise<boolean> {
  const rows = await db
    .delete(googleAccount)
    .where(
      and(
        eq(googleAccount.userId, userId),
        eq(googleAccount.id, accountId),
      ),
    )
    .returning({ id: googleAccount.id });
  return rows.length > 0;
}

async function getUnifiedTokenResponse(
  account: GoogleAccountRow,
  forceRefresh: boolean,
): Promise<ConnectTokenResponse> {
  const connector = googleWorkspaceConfiguration().connector;
  if (!connector) {
    throw new Error(
      "Google Workspace is not configured. Attach GOOGLE_WORKSPACE_CONNECTOR.",
    );
  }
  return getTokenResponse(
    connector,
    {
      subject: connectionSubjectForGoogleAccount(account.workspaceSubjectId),
      ...googleWorkspaceTokenParams(),
    },
    { forceRefresh },
  );
}

async function getLegacyTokenResponse(
  userId: string,
  account: GoogleAccountRow,
  id: GoogleWorkspaceConnectionId,
  forceRefresh: boolean,
): Promise<ConnectTokenResponse> {
  const connector = legacyConnectionConfiguration(id).connector;
  if (!connector) throw new Error(`${id} is not configured.`);
  const subject =
    id === "gmail"
      ? connectionSubjectForMailbox(userId, account.subjectId)
      : connectionSubjectForUser(userId);
  const response = await getTokenResponse(
    connector,
    { subject, ...connectionTokenParams(id) },
    { forceRefresh },
  );
  const expected = normalizedEmail(account.emailLabel);
  const actual = normalizedEmail(accountLabelFromToken(response));
  if (id !== "gmail" && expected && actual && expected !== actual) {
    throw new Error(
      `The legacy ${id} grant belongs to ${actual}, not ${expected}. Reconnect this Google account.`,
    );
  }
  return response;
}

async function resolveAccount(
  userId: string,
  accountId?: string | null,
): Promise<GoogleAccountRow> {
  await ensureLegacyMailAccount(userId);
  const accounts = await listGoogleAccounts(userId);
  if (accountId) {
    const account = accounts.find((candidate) => candidate.id === accountId);
    if (!account) throw new Error("That Google account is not connected.");
    return account;
  }
  if (accounts.length === 1 && accounts[0]) return accounts[0];
  if (accounts.length > 1) {
    throw new Error(
      "Multiple Google accounts are connected. Pass accountId to choose one.",
    );
  }
  throw new Error("Connect a Google account in Settings before using Google.");
}

export async function resolveGoogleAccountToken(
  id: GoogleWorkspaceConnectionId,
  userId: string,
  accountId?: string | null,
  options?: { readonly forceRefresh?: boolean },
): Promise<{ readonly token: string; readonly account: GoogleAccountRow }> {
  let account: GoogleAccountRow;
  try {
    account = await resolveAccount(userId, accountId);
  } catch (error) {
    // Users with a legacy non-Gmail grant may not have an account row yet.
    if (accountId) throw error;
    const connector = legacyConnectionConfiguration(id).connector;
    if (!connector) throw error;
    const response = await getTokenResponse(
      connector,
      {
        subject: connectionSubjectForUser(userId),
        ...connectionTokenParams(id),
      },
      { forceRefresh: options?.forceRefresh === true },
    );
    const materialized = await createGoogleAccount(userId);
    const label = await googleEmailFromToken(response, null);
    await updateGoogleAccountLabel(userId, materialized.id, label);
    return {
      token: response.token,
      account: { ...materialized, emailLabel: label },
    };
  }

  try {
    const response = await getUnifiedTokenResponse(
      account,
      options?.forceRefresh === true,
    );
    const label = await googleEmailFromToken(response, account.emailLabel);
    if (label !== account.emailLabel) {
      await updateGoogleAccountLabel(userId, account.id, label);
      account = { ...account, emailLabel: label };
    }
    return { token: response.token, account };
  } catch (error) {
    if (!isMissingGrant(error)) throw error;
  }

  const legacy = await getLegacyTokenResponse(
    userId,
    account,
    id,
    options?.forceRefresh === true,
  );
  return { token: legacy.token, account };
}

const summaryRequests = new Map<
  string,
  Promise<readonly GoogleAccountSummary[]>
>();

export function listGoogleAccountSummaries(
  userId: string,
): Promise<readonly GoogleAccountSummary[]> {
  const active = summaryRequests.get(userId);
  if (active) return active;
  const request = loadGoogleAccountSummaries(userId).finally(() => {
    if (summaryRequests.get(userId) === request) {
      summaryRequests.delete(userId);
    }
  });
  summaryRequests.set(userId, request);
  return request;
}

async function loadGoogleAccountSummaries(
  userId: string,
): Promise<readonly GoogleAccountSummary[]> {
  await ensureLegacyMailAccount(userId);
  let accounts = await listGoogleAccounts(userId);
  // Materialize old product-only grants so Settings can group them by Google
  // identity and offer one account-level reconnect.
  for (const id of GOOGLE_WORKSPACE_CONNECTION_IDS) {
    if (id === "gmail") continue;
    const connector = legacyConnectionConfiguration(id).connector;
    if (!connector) continue;
    try {
      const token = await getTokenResponse(connector, {
        subject: connectionSubjectForUser(userId),
        ...connectionTokenParams(id),
      });
      const label = normalizedEmail(accountLabelFromToken(token));
      if (!label) continue;
      const existing = accounts.find(
        (account) => normalizedEmail(account.emailLabel) === label,
      );
      if (!existing) {
        const created = await createGoogleAccount(userId);
        await updateGoogleAccountLabel(userId, created.id, label);
        accounts = [...accounts, { ...created, emailLabel: label }];
      }
    } catch {
      // Missing and transient legacy grants do not block the account list.
    }
  }
  const workspaceConfigured = Boolean(googleWorkspaceConfiguration().connector);

  return Promise.all(
    accounts.map(async (account): Promise<GoogleAccountSummary> => {
      if (workspaceConfigured) {
        try {
          const token = await getUnifiedTokenResponse(account, false);
          const label = await googleEmailFromToken(token, account.emailLabel);
          if (label !== account.emailLabel) {
            await updateGoogleAccountLabel(userId, account.id, label);
          }
          return {
            id: account.id,
            emailLabel: label,
            nickname: account.nickname,
            status: "connected",
            detail: label
              ? `Connected as ${label} across Google Workspace.`
              : "Connected across Google Workspace.",
            legacyConnectionIds: [],
          };
        } catch (error) {
          if (!isMissingGrant(error)) {
            return {
              id: account.id,
              emailLabel: account.emailLabel,
              nickname: account.nickname,
              status: "unknown",
              detail: "Could not verify this Google account right now.",
              legacyConnectionIds: [],
            };
          }
        }
      }

      const legacy: GoogleWorkspaceConnectionId[] = [];
      for (const id of GOOGLE_WORKSPACE_CONNECTION_IDS) {
        try {
          await getLegacyTokenResponse(userId, account, id, false);
          legacy.push(id);
        } catch {
          // A legacy product grant is optional.
        }
      }
      if (legacy.length > 0) {
        return {
          id: account.id,
          emailLabel: account.emailLabel,
          nickname: account.nickname,
          status: "legacy",
          detail: "Connected to some Google products. Reconnect once to unify access.",
          legacyConnectionIds: legacy,
        };
      }
      return {
        id: account.id,
        emailLabel: account.emailLabel,
        nickname: account.nickname,
        status: workspaceConfigured ? "not-connected" : "unavailable",
        detail: workspaceConfigured
          ? "Not authorized. Connect this Google account."
          : "Google Workspace connector is not configured.",
        legacyConnectionIds: [],
      };
    }),
  );
}
