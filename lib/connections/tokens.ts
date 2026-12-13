import { getToken } from "@vercel/connect";

import {
  connectionConfiguration,
  connectionSubjectForUser,
} from "@/lib/connections/catalog";
import { connectionTokenParams } from "@/lib/connections/oauth-scopes";

/**
 * Resolve the signed-in user's GitHub OAuth bearer via Vercel Connect.
 * Tokens stay in the app runtime — never passed into the sandbox.
 */
export async function getGithubUserToken(userId: string): Promise<string> {
  const connector = connectionConfiguration("github").connector;
  if (!connector) {
    throw new Error(
      "GitHub is not configured. Attach GITHUB_CONNECTOR, then connect GitHub in Settings → GitHub.",
    );
  }
  return getToken(connector, {
    subject: connectionSubjectForUser(userId),
    ...connectionTokenParams("github"),
  });
}

/**
 * Resolve the signed-in user's Gmail OAuth bearer via Vercel Connect, for the
 * REST send call. Prefer {@link getGmailTokenForMailbox} when a mailbox id is
 * known. Requests compose + modify scopes; older grants must re-authorize.
 */
export async function getGmailUserToken(userId: string): Promise<string> {
  const { getGmailTokenForMailbox } = await import("@/lib/mail/accounts");
  const { token } = await getGmailTokenForMailbox(userId);
  return token;
}

/**
 * Resolve the signed-in user's Google Calendar OAuth bearer via Vercel Connect.
 * Tokens stay in the app runtime — never passed into the sandbox.
 */
export async function getCalendarUserToken(userId: string): Promise<string> {
  const connector = connectionConfiguration("calendar").connector;
  if (!connector) {
    throw new Error(
      "Calendar is not configured. Attach CALENDAR_CONNECTOR, then connect Google Calendar in Settings.",
    );
  }
  // Bypass the per-container @vercel/connect in-memory cache so reconnecting
  // in Settings immediately takes effect across warm serverless instances.
  return getToken(
    connector,
    {
      subject: connectionSubjectForUser(userId),
      ...connectionTokenParams("calendar"),
    },
    { forceRefresh: true },
  );
}

/**
 * Resolve the signed-in user's Google Drive OAuth bearer via Vercel Connect.
 * Tokens stay in the app runtime — never passed into the sandbox.
 */
export async function getDriveUserToken(userId: string): Promise<string> {
  const connector = connectionConfiguration("drive").connector;
  if (!connector) {
    throw new Error(
      "Google Drive is not configured. Attach DRIVE_CONNECTOR, then connect Google Drive in Settings.",
    );
  }
  return getToken(
    connector,
    {
      subject: connectionSubjectForUser(userId),
      ...connectionTokenParams("drive"),
    },
    { forceRefresh: true },
  );
}

/** Resolve the signed-in user's Vercel OAuth bearer via Vercel Connect. */
export async function getVercelUserToken(userId: string): Promise<string> {
  const connector = connectionConfiguration("vercel").connector;
  if (!connector) {
    throw new Error(
      "Vercel is not configured. Attach VERCEL_CONNECTOR, then connect Vercel in Settings → Vercel.",
    );
  }
  return getToken(connector, {
    subject: connectionSubjectForUser(userId),
  });
}

/** Resolve the signed-in user's Expo MCP OAuth bearer via Vercel Connect. */
export async function getExpoUserToken(userId: string): Promise<string> {
  const connector = connectionConfiguration("expo").connector;
  if (!connector) {
    throw new Error(
      "Expo is not configured. Attach EXPO_CONNECTOR, then connect Expo in Profile → Coder → Expo.",
    );
  }
  return getToken(connector, {
    subject: connectionSubjectForUser(userId),
    ...connectionTokenParams("expo"),
  });
}

/** Resolve the signed-in user's Slack OAuth bearer via Vercel Connect. */
export async function getSlackUserToken(userId: string): Promise<string> {
  const connector = connectionConfiguration("slack").connector;
  if (!connector) {
    throw new Error(
      "Slack is not configured. Attach SLACK_CONNECTOR, then connect Slack in Settings → Connections.",
    );
  }
  return getToken(connector, {
    subject: connectionSubjectForUser(userId),
    ...connectionTokenParams("slack"),
  });
}

/** Resolve the signed-in user's Outlook / Microsoft 365 bearer via Vercel Connect. */
export async function getOutlookUserToken(userId: string): Promise<string> {
  const connector = connectionConfiguration("outlook").connector;
  if (!connector) {
    throw new Error(
      "Outlook is not configured. Attach OUTLOOK_CONNECTOR, then connect Outlook in Settings → Connections.",
    );
  }
  return getToken(connector, {
    subject: connectionSubjectForUser(userId),
    ...connectionTokenParams("outlook"),
  });
}
