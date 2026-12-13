import { Platform } from "react-native";
import {
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Purchase,
} from "expo-iap";
import { showManageSubscriptionsIOS } from "expo-iap/build/modules/ios";

import { AGENT_URL, getAuthCookie } from "./eve-transport";
import {
  APPLE_IAP_SUBSCRIPTION_ID,
  APPLE_USAGE_PRODUCT_IDS,
} from "./iap-products";
import { sessionInvalid } from "./session-store";

let connectionReady = false;
const activeInFlightSkus = new Set<string>();
const processingTransactionIds = new Set<string>();

function authHeaders(): HeadersInit {
  const token = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

export async function ensureIapConnection(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  if (connectionReady) return true;
  try {
    await initConnection();
    connectionReady = true;
    return true;
  } catch {
    return false;
  }
}

export async function teardownIapConnection(): Promise<void> {
  if (!connectionReady) return;
  try {
    await endConnection();
  } catch {
    // ignore
  }
  connectionReady = false;
}

function purchaseJws(purchase: Purchase): string | null {
  const token =
    typeof purchase.purchaseToken === "string" ? purchase.purchaseToken.trim() : "";
  return token || null;
}

async function verifyOnServer(signedTransaction: string): Promise<void> {
  const response = await fetch(`${AGENT_URL}/api/billing/apple/verify`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ signedTransaction }),
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Signed out. Sign in again to finish your purchase.");
  }
  const body = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  if (!response.ok) {
    throw new Error(body?.error ?? "Could not verify Apple purchase.");
  }
}

async function finalizePurchase(
  purchase: Purchase,
  isConsumable: boolean,
): Promise<void> {
  const jws = purchaseJws(purchase);
  if (!jws) {
    throw new Error("Purchase is missing a StoreKit transaction token.");
  }
  await verifyOnServer(jws);
  await finishTransaction({ purchase, isConsumable });
}

function waitForPurchase(sku: string): Promise<Purchase> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      updated.remove();
      errored.remove();
      reject(new Error("Purchase timed out."));
    }, 120_000);

    const updated = purchaseUpdatedListener((purchase) => {
      if (purchase.productId !== sku) return;
      clearTimeout(timeout);
      updated.remove();
      errored.remove();
      resolve(purchase);
    });

    const errored = purchaseErrorListener((error) => {
      clearTimeout(timeout);
      updated.remove();
      errored.remove();
      const message = error.message || "Purchase failed.";
      if (
        error.code === "user-cancelled" ||
        /cancel/i.test(message)
      ) {
        reject(new Error("Purchase cancelled."));
        return;
      }
      reject(new Error(message));
    });
  });
}

export async function fetchIapCatalog(): Promise<{
  readonly subscription: { readonly id: string } | null;
  readonly packs: readonly { readonly id: string }[];
}> {
  if (!(await ensureIapConnection())) {
    return { subscription: null, packs: [] };
  }

  const [subs, packs] = await Promise.all([
    fetchProducts({
      skus: [APPLE_IAP_SUBSCRIPTION_ID],
      type: "subs",
    }),
    fetchProducts({
      skus: [...APPLE_USAGE_PRODUCT_IDS],
      type: "in-app",
    }),
  ]);

  const subscription =
    (subs ?? []).find((product) => product.id === APPLE_IAP_SUBSCRIPTION_ID) ??
    null;
  return { subscription, packs: packs ?? [] };
}

function isMissingSkuError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    /sku not found/i.test(error.message) ||
    /sku-not-found/i.test(error.message) ||
    /invalid product/i.test(error.message) ||
    /product not (found|available)/i.test(error.message) ||
    /could not find product/i.test(error.message)
  );
}

function missingSkuMessage(productId: string): string {
  if (__DEV__) {
    return `App Store did not return product “${productId}”. Sign into a Sandbox Apple ID under Settings → App Store, confirm the product exists in App Store Connect, then try again.`;
  }
  return "This purchase option is temporarily unavailable from the App Store. Please try again shortly.";
}

function describeIapPurchaseError(error: unknown, productId: string): Error {
  if (!(error instanceof Error)) {
    return new Error("Purchase failed.");
  }
  if (isMissingSkuError(error)) {
    return new Error(missingSkuMessage(productId));
  }
  if (
    /sandbox/i.test(error.message) &&
    /account|sign.?in|login/i.test(error.message)
  ) {
    return new Error(
      __DEV__
        ? "Sign into a Sandbox Apple ID (Settings → App Store → Sandbox Account), then retry the purchase."
        : "Sign into your Apple ID in Settings → App Store, then try again.",
    );
  }
  return error;
}

/**
 * When Xcode StoreKit Testing is not attached, Maestro gets "SKU not found".
 * Local agents with PEARL_E2E_HELPERS=1 expose /api/e2e/apple-iap as a stand-in.
 * Strictly gated out of production builds.
 */
async function tryE2eAppleIapGrant(productId: string): Promise<boolean> {
  if (!__DEV__ && process.env.EXPO_PUBLIC_E2E !== "1") {
    return false;
  }
  try {
    const response = await fetch(`${AGENT_URL}/api/e2e/apple-iap`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ productId }),
    });
    if (response.status === 404) return false;
    if (!response.ok) return false;
    return true;
  } catch {
    return false;
  }
}

async function requestAndWaitForPurchase(input: {
  readonly sku: string;
  readonly type: "subs" | "in-app";
}): Promise<Purchase> {
  activeInFlightSkus.add(input.sku);
  try {
    const pending = waitForPurchase(input.sku);
    // Attach immediately so purchaseErrorListener rejections during
    // requestPurchase do not log as "Uncaught (in promise)".
    void pending.catch(() => {});
    await requestPurchase({
      request: { apple: { sku: input.sku } },
      type: input.type,
    });
    return await pending;
  } finally {
    activeInFlightSkus.delete(input.sku);
  }
}

export async function purchaseAppleSubscription(): Promise<void> {
  if (!(await ensureIapConnection())) {
    throw new Error("In-app purchases are unavailable on this device.");
  }
  try {
    const catalog = await fetchIapCatalog();
    if (!catalog.subscription) {
      throw new Error(missingSkuMessage(APPLE_IAP_SUBSCRIPTION_ID));
    }
    const purchase = await requestAndWaitForPurchase({
      sku: APPLE_IAP_SUBSCRIPTION_ID,
      type: "subs",
    });
    await finalizePurchase(purchase, false);
  } catch (error) {
    if (
      isMissingSkuError(error) &&
      (await tryE2eAppleIapGrant(APPLE_IAP_SUBSCRIPTION_ID))
    ) {
      return;
    }
    throw describeIapPurchaseError(error, APPLE_IAP_SUBSCRIPTION_ID);
  }
}

export async function purchaseAppleUsagePack(productId: string): Promise<void> {
  if (!(await ensureIapConnection())) {
    throw new Error("In-app purchases are unavailable on this device.");
  }
  if (!APPLE_USAGE_PRODUCT_IDS.includes(productId as (typeof APPLE_USAGE_PRODUCT_IDS)[number])) {
    throw new Error("Unknown usage pack.");
  }
  try {
    const catalog = await fetchIapCatalog();
    if (!catalog.packs.some((pack) => pack.id === productId)) {
      throw new Error(missingSkuMessage(productId));
    }
    const purchase = await requestAndWaitForPurchase({
      sku: productId,
      type: "in-app",
    });
    await finalizePurchase(purchase, true);
  } catch (error) {
    if (isMissingSkuError(error) && (await tryE2eAppleIapGrant(productId))) {
      return;
    }
    throw describeIapPurchaseError(error, productId);
  }
}

/**
 * Startup transaction listener for interrupted purchases, Ask-to-Buy approvals,
 * and background subscription renewals delivered by StoreKit outside an active
 * checkout sheet.
 */
export function startBackgroundIapTransactionListener(
  onFinalized?: () => void,
): () => void {
  if (Platform.OS !== "ios") return () => {};
  let disposed = false;
  let subscription: { remove: () => void } | null = null;

  void ensureIapConnection().then((ok) => {
    if (!ok || disposed) return;
    subscription = purchaseUpdatedListener((purchase) => {
      if (!getAuthCookie()) return;
      if (activeInFlightSkus.has(purchase.productId)) return;
      const txId =
        purchase.transactionId ||
        purchase.purchaseToken ||
        `${purchase.productId}:${purchase.transactionDate ?? ""}`;
      if (processingTransactionIds.has(txId)) return;
      const isConsumable = APPLE_USAGE_PRODUCT_IDS.includes(
        purchase.productId as (typeof APPLE_USAGE_PRODUCT_IDS)[number],
      );
      const isKnownSub = purchase.productId === APPLE_IAP_SUBSCRIPTION_ID;
      if (!isConsumable && !isKnownSub) return;

      processingTransactionIds.add(txId);
      void finalizePurchase(purchase, isConsumable)
        .then(() => {
          onFinalized?.();
        })
        .catch(() => {
          // Leave unfinished so StoreKit retries on next launch.
        })
        .finally(() => {
          processingTransactionIds.delete(txId);
        });
    });
  });

  return () => {
    disposed = true;
    subscription?.remove();
  };
}

/**
 * StoreKit subscription management sheet. Sandbox subscriptions live here,
 * not on the production apps.apple.com subscriptions page.
 */
export async function manageAppleSubscription(): Promise<void> {
  if (Platform.OS !== "ios") {
    throw new Error("Apple subscriptions are managed on iOS.");
  }
  if (!(await ensureIapConnection())) {
    throw new Error("In-app purchases are unavailable on this device.");
  }
  await showManageSubscriptionsIOS();
}

/** Restore active Apple subscriptions and re-verify on the server. */
export async function restoreApplePurchases(): Promise<number> {
  if (!(await ensureIapConnection())) {
    throw new Error("In-app purchases are unavailable on this device.");
  }
  const purchases = await getAvailablePurchases();
  let restored = 0;
  for (const purchase of purchases ?? []) {
    if (purchase.productId !== APPLE_IAP_SUBSCRIPTION_ID) continue;
    try {
      await finalizePurchase(purchase, false);
      restored += 1;
    } catch {
      // continue other transactions
    }
  }
  return restored;
}
