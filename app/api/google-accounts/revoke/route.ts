import {
  deleteTokenCacheEntry,
  getTokenResponse,
  revokeToken,
} from "@vercel/connect";
import { NextResponse } from "next/server";

import {
  connectionSubjectForUser,
  GOOGLE_WORKSPACE_CONNECTION_IDS,
  googleWorkspaceConfiguration,
  legacyConnectionConfiguration,
} from "@/lib/connections/catalog";
import {
  connectionTokenParams,
  googleWorkspaceTokenParams,
} from "@/lib/connections/oauth-scopes";
import { accountLabelFromToken } from "@/lib/connections/status";
import {
  deleteGoogleAccount,
  getGoogleAccountForUser,
  listGoogleAccounts,
  listGoogleAccountSummaries,
} from "@/lib/google/accounts";
import {
  connectionSubjectForGoogleAccount,
  connectionSubjectForMailbox,
} from "@/lib/mail/subjects";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

function normalized(value: string | null | undefined): string | null {
  const result = value?.trim().toLowerCase();
  return result || null;
}

export async function POST(request: Request) {
  const origin = new URL(request.url).origin;
  const browserOrigin = request.headers.get("origin");
  if (browserOrigin && browserOrigin !== origin) {
    return NextResponse.json({ error: "Origin not allowed." }, { status: 403 });
  }
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  if (setup.authMode !== "email" && setup.authMode !== "vercel") {
    return NextResponse.json(
      { error: "A personal account is required." },
      { status: 403, headers: PRIVATE },
    );
  }
  const body = (await request.json().catch(() => null)) as {
    accountId?: unknown;
  } | null;
  if (typeof body?.accountId !== "string" || !body.accountId.trim()) {
    return NextResponse.json(
      { error: "accountId is required." },
      { status: 400, headers: PRIVATE },
    );
  }
  const account = await getGoogleAccountForUser(
    viewer.id,
    body.accountId.trim(),
  );
  if (!account) {
    return NextResponse.json(
      { error: "Unknown Google account." },
      { status: 404, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      key: viewer.id,
      prefix: "google-accounts-revoke",
      limit: 12,
      windowSeconds: 300,
    });
    const workspace = googleWorkspaceConfiguration();
    if (workspace.connector) {
      const subject = connectionSubjectForGoogleAccount(
        account.workspaceSubjectId,
      );
      try {
        await revokeToken(workspace.connector, { subject });
      } catch {
        // A missing grant must not keep a stale local row.
      }
      deleteTokenCacheEntry(workspace.connector, {
        subject,
        ...googleWorkspaceTokenParams(),
      });
    }

    const allAccounts = await listGoogleAccounts(viewer.id);
    const expected = normalized(account.emailLabel);
    for (const id of GOOGLE_WORKSPACE_CONNECTION_IDS) {
      const config = legacyConnectionConfiguration(id);
      if (!config.connector) continue;
      const subject =
        id === "gmail"
          ? connectionSubjectForMailbox(viewer.id, account.subjectId)
          : connectionSubjectForUser(viewer.id);
      let sameIdentity = id === "gmail";
      if (!sameIdentity) {
        try {
          const token = await getTokenResponse(config.connector, {
            subject,
            ...connectionTokenParams(id),
          });
          sameIdentity =
            allAccounts.length === 1 ||
            (expected !== null &&
              normalized(accountLabelFromToken(token)) === expected);
        } catch {
          sameIdentity = false;
        }
      }
      if (!sameIdentity) continue;
      try {
        await revokeToken(config.connector, { subject });
      } catch {
        // Best-effort legacy cleanup.
      }
      deleteTokenCacheEntry(config.connector, {
        subject,
        ...connectionTokenParams(id),
      });
    }

    await deleteGoogleAccount(viewer.id, account.id);
    const accounts = await listGoogleAccountSummaries(viewer.id);
    return NextResponse.json({ accounts }, { headers: PRIVATE });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: 429,
          headers: { ...PRIVATE, "Retry-After": String(error.retryAfter) },
        },
      );
    }
    return NextResponse.json(
      { error: "Could not disconnect Google account." },
      { status: 502, headers: PRIVATE },
    );
  }
}
