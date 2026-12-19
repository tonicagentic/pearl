import { withUserDb } from "@/lib/finance/db";
import { prisma } from "@/lib/finance/prisma";

import { requirePrincipalUser } from "#lib/principal.js";

export const CONNECT_FINANCES_HINT =
  "No linked bank accounts in Pearl Finances yet. Ask the user to connect " +
  "banks in Finances → Connections (Plaid Link). Do not invent balances, " +
  "categories, or spend totals.";

export function financeConfigured(): boolean {
  return Boolean(process.env.FINANCE_DATABASE_URL?.trim());
}

type Principal = Parameters<typeof requirePrincipalUser>[0];

/**
 * Resolve the signed-in user and run a finance read under RLS.
 * Returns a structured error the model can surface (never invent figures).
 */
export async function withFinanceUserRead<T>(
  principal: Principal,
  fn: (userId: string) => Promise<T>,
): Promise<
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string; readonly needsConnect?: boolean }
> {
  if (!financeConfigured()) {
    return {
      ok: false,
      error:
        "Pearl Finances is not configured on this deploy " +
        "(FINANCE_DATABASE_URL missing). Tell the user finances are unavailable " +
        "here; do not invent numbers.",
    };
  }

  const auth = await requirePrincipalUser(principal);
  if ("error" in auth) {
    return { ok: false, error: "No signed-in user for Finances." };
  }

  try {
    const data = await withUserDb(auth.userId, () => fn(auth.userId));
    return { ok: true, data };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "Could not read Pearl Finances.",
    };
  }
}

/** Resolve the signed-in user and run a finance mutation under RLS. */
export async function withFinanceUserWrite<T>(
  principal: Principal,
  fn: (userId: string) => Promise<T>,
): Promise<
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string; readonly needsConnect?: boolean }
> {
  if (!financeConfigured()) {
    return {
      ok: false,
      error:
        "Pearl Finances is not configured on this deploy " +
        "(FINANCE_DATABASE_URL missing). Tell the user finances are unavailable " +
        "here; do not invent numbers.",
    };
  }
  const auth = await requirePrincipalUser(principal);
  if ("error" in auth) {
    return { ok: false, error: "No signed-in user for Finances." };
  }
  try {
    const data = await withUserDb(auth.userId, () => fn(auth.userId));
    return { ok: true, data };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "Could not update Pearl Finances.",
    };
  }
}

/** True when the user has at least one ledger account (Plaid or otherwise). */
export async function countFinanceAccounts(): Promise<number> {
  return prisma.account.count();
}
