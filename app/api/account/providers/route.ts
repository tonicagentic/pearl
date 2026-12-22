import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { after } from "next/server";

import { auth } from "@/lib/auth";
import { passwordValidationMessage } from "@/lib/auth/password-policy";
import { getConfiguredSocialProviders } from "@/lib/auth-social";
import { db } from "@/lib/db/client";
import { account } from "@/lib/db/schema";
import { sendUserAlert } from "@/lib/email/alerts";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

async function requireAuthenticatedViewer(request: Request) {
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") {
    return {
      error: NextResponse.json(
        { error: "Account management requires durable storage." },
        { status: 503, headers: PRIVATE },
      ),
    };
  }
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) {
    return {
      error: NextResponse.json(
        { error: "Sign in required." },
        { status: 401, headers: PRIVATE },
      ),
    };
  }
  return { viewer };
}

async function listUserProviders(userId: string) {
  const rows = await db
    .select({
      id: account.id,
      providerId: account.providerId,
      accountId: account.accountId,
      createdAt: account.createdAt,
      hasPassword: account.password,
    })
    .from(account)
    .where(eq(account.userId, userId));

  const hasPassword = rows.some(
    (row) => row.providerId === "credential" && Boolean(row.hasPassword),
  );
  const providers = rows
    .filter((row) => row.providerId !== "credential")
    .map((row) => ({
      id: row.id,
      providerId: row.providerId,
      accountId: row.accountId,
      createdAt: row.createdAt.toISOString(),
    }));

  const configured = getConfiguredSocialProviders();
  return {
    hasPassword,
    providers,
    configured: {
      google: configured.google,
      apple: configured.apple,
    },
  };
}

/** List linked OAuth sign-in providers and password status for the viewer. */
export async function GET(request: Request) {
  const authResult = await requireAuthenticatedViewer(request);
  if ("error" in authResult) return authResult.error;

  const summary = await listUserProviders(authResult.viewer.id);
  return NextResponse.json(summary, { headers: PRIVATE });
}

/**
 * Account sign-in mutations:
 * - `{ op: "set-password", newPassword }` — sets an initial password for OAuth-only users.
 * - `{ op: "unlink", providerId, accountId? }` — unlinks an OAuth provider (guarded against lockout).
 */
export async function POST(request: Request) {
  const authResult = await requireAuthenticatedViewer(request);
  if ("error" in authResult) return authResult.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: PRIVATE },
    );
  }

  const op = body.op;

  if (op === "set-password") {
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";
    const validationError = passwordValidationMessage(newPassword);
    if (validationError) {
      return NextResponse.json(
        { error: validationError },
        { status: 400, headers: PRIVATE },
      );
    }
    try {
      await auth.api.setPassword({
        body: { newPassword },
        headers: request.headers,
      });
      after(async () => {
        try {
          await sendUserAlert({
            userId: authResult.viewer.id,
            eventKey: `password-set:${authResult.viewer.id}`,
            template: "account.password-changed",
            variables: { securityUrl: "https://pearl.diy/settings/account" },
          });
        } catch (error) {
          console.error("[account/providers] password alert failed", error);
        }
      });
      const summary = await listUserProviders(authResult.viewer.id);
      return NextResponse.json({ ok: true, ...summary }, { headers: PRIVATE });
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Could not set password.",
        },
        { status: 400, headers: PRIVATE },
      );
    }
  }

  if (op === "unlink") {
    const providerId =
      typeof body.providerId === "string" ? body.providerId.trim() : "";
    const accountId =
      typeof body.accountId === "string" ? body.accountId.trim() : "";
    if (!providerId || providerId === "credential") {
      return NextResponse.json(
        { error: "Specify a valid OAuth provider to unlink." },
        { status: 400, headers: PRIVATE },
      );
    }

    const current = await listUserProviders(authResult.viewer.id);
    const matching = current.providers.filter(
      (p) =>
        p.providerId === providerId &&
        (!accountId || p.accountId === accountId),
    );
    if (matching.length === 0) {
      return NextResponse.json(
        { error: "Provider is not linked to this account." },
        { status: 404, headers: PRIVATE },
      );
    }

    const remainingProviders = current.providers.length - matching.length;
    if (!current.hasPassword && remainingProviders < 1) {
      return NextResponse.json(
        {
          error:
            "Set a password or link another sign-in provider before unlinking your last sign-in method.",
        },
        { status: 400, headers: PRIVATE },
      );
    }

    const where = accountId
      ? and(
          eq(account.userId, authResult.viewer.id),
          eq(account.providerId, providerId),
          eq(account.accountId, accountId),
        )
      : and(
          eq(account.userId, authResult.viewer.id),
          eq(account.providerId, providerId),
        );

    await db.delete(account).where(where);
    after(async () => {
      try {
        await sendUserAlert({
          userId: authResult.viewer.id,
          eventKey: `provider-unlinked:${matching.map((item) => item.id).join(",")}`,
          template: "account.signin-method-changed",
          variables: {
            provider: providerId,
            action: "unlinked",
            securityUrl: "https://pearl.diy/settings/account",
          },
        });
      } catch (error) {
        console.error("[account/providers] unlink alert failed", error);
      }
    });
    const summary = await listUserProviders(authResult.viewer.id);
    return NextResponse.json({ ok: true, ...summary }, { headers: PRIVATE });
  }

  return NextResponse.json(
    { error: "Unsupported operation." },
    { status: 400, headers: PRIVATE },
  );
}
