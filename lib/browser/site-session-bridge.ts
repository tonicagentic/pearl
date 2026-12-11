import type { BrowserSessionHandle } from "@/lib/browser/session";
import {
  decryptSiteStorageState,
  getSiteSessionByDomain,
  normalizeSiteDomain,
  saveSiteSession,
  touchSiteSession,
} from "@/lib/browser/site-sessions";
import { callBrowserAction } from "@/lib/browser/client";

/**
 * If the user has a saved login for the navigate target domain, inject
 * Playwright storageState into the live browser before/alongside navigation.
 * Never returns cookie values to the caller.
 */
export async function hydrateSiteSessionIfSaved(input: {
  readonly userId: string;
  readonly handle: BrowserSessionHandle;
  readonly url: string;
}): Promise<{ readonly hydratedDomain: string | null }> {
  let domain: string;
  try {
    domain = normalizeSiteDomain(new URL(input.url).hostname);
  } catch {
    return { hydratedDomain: null };
  }

  const row = await getSiteSessionByDomain(input.userId, domain);
  if (!row) return { hydratedDomain: null };

  try {
    const storageState = await decryptSiteStorageState(row);
    await callBrowserAction(input.handle, {
      action: "set_storage_state",
      storageState,
    });
    await touchSiteSession(input.userId, domain);
    return { hydratedDomain: domain };
  } catch {
    return { hydratedDomain: null };
  }
}

/**
 * Export storageState from the live browser and encrypt it for the domain.
 * Uses a single raw control-server POST because callBrowserAction strips
 * storageState from its return value.
 */
export async function captureAndSaveSiteSession(input: {
  readonly userId: string;
  readonly handle: BrowserSessionHandle;
  readonly domain: string;
  readonly label?: string;
}): Promise<{ readonly domain: string }> {
  const response = await fetch(`${input.handle.baseUrl}/action`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-browser-secret": input.handle.controlSecret,
    },
    body: JSON.stringify({ action: "get_storage_state" }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    throw new Error(
      detail ||
        `Could not export browser storage state (${response.status}).`,
    );
  }

  const body = (await response.json()) as {
    storageState?: unknown;
    ok?: boolean;
    note?: string;
  };
  if (!body.storageState) {
    throw new Error(
      body.note?.trim() || "Could not export browser storage state.",
    );
  }

  const site = await saveSiteSession({
    userId: input.userId,
    domain: input.domain,
    label: input.label,
    storageState: body.storageState,
  });
  return { domain: site.domain };
}
