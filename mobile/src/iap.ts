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

import { AGENT_URL, getAuthCookie } from "./eve-transport";
import {
  APPLE_IAP_SUBSCRIPTION_ID,
  APPLE_USAGE_PRODUCT_IDS,
} from "./iap-products";

let connectionReady = false;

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

type PurchaseWait = {
  readonly promise: Promise<Purchase>;
  cancel: () => void;
};

function waitForPurchase(sku: string): PurchaseWait {
  let removeUpdated = () => {};
  let removeErrored = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  let rejectPromise: (error: Error) => void = () => {};

  const close = () => {
    if (settled) return false;
    settled = true;
    if (timer) clearTimeout(timer);
    removeUpdated();
    removeErrored();
    return true;
  };

  const promise = new Promise<Purchase>((resolve, reject) => {
    rejectPromise = reject;
    timer = setTimeout(() => {
      if (!close()) return;
      reject(new Error("Purchase timed out."));
    }, 120_000);

    const updated = purchaseUpdatedListener((purchase) => {
      if (purchase.productId !== sku) return;
      if (purchase.purchaseState === "pending") {
        if (!close()) return;
        reject(new Error("Purchase is waiting for approval."));
        return;
      }
      if (!close()) return;
      resolve(purchase);
    });
    removeUpdated = () => updated.remove();

    const errored = purchaseErrorListener((error) => {
      if (error.productId && error.productId !== sku) return;
      if (!close()) return;
      const message = error.message || "Purchase failed.";
      if (error.code === "user-cancelled" || /cancel/i.test(message)) {
        reject(new Error("Purchase cancelled."));
        return;
      }
      if (
        error.code === "deferred-payment" ||
        error.code === "pending" ||
        /pending approval/i.test(message)
      ) {
        reject(new Error("Purchase is waiting for approval."));
        return;
      }
      reject(new Error(message));
    });
    removeErrored = () => errored.remove();
  });

  // Store errors can reject after the caller has already moved on.
  promise.catch(() => {});

  return {
    promise,
    cancel() {
      if (!close()) return;
      rejectPromise(new Error("Purchase ended."));
    },
  };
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

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "Purchase failed.";
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error)) return "";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : "";
}

function asPurchaseError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(errorText(error));
}

/**
 * StoreKit Testing is often not attached under Maestro. expo-iap reports that
 * as code `sku-not-found` and message "Requested product could not be found",
 * not the literal "SKU not found".
 */
function isMissingSkuError(error: unknown): boolean {
  const code = errorCode(error);
  if (
    code === "sku-not-found" ||
    code === "item-unavailable" ||
    code === "E_ITEM_UNAVAILABLE"
  ) {
    return true;
  }
  const message = errorText(error);
  return (
    /sku not found/i.test(message) ||
    /sku-not-found/i.test(message) ||
    /could not be found/i.test(message) ||
    /invalid product/i.test(message) ||
    /not available for purchase/i.test(message)
  );
}

/**
 * When Xcode StoreKit Testing is not attached, Maestro gets "SKU not found".
 * Local agents with PEARL_E2E_HELPERS=1 expose /api/e2e/apple-iap as a stand-in.
 */
async function tryE2eAppleIapGrant(productId: string): Promise<boolean> {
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

export async function purchaseAppleSubscription(): Promise<void> {
  if (!(await ensureIapConnection())) {
    throw new Error("In-app purchases are unavailable on this device.");
  }
  const pending = waitForPurchase(APPLE_IAP_SUBSCRIPTION_ID);
  try {
    await requestPurchase({
      request: { apple: { sku: APPLE_IAP_SUBSCRIPTION_ID } },
      type: "subs",
    });
    const purchase = await pending.promise;
    await finalizePurchase(purchase, false);
  } catch (error) {
    pending.cancel();
    if (
      isMissingSkuError(error) &&
      (await tryE2eAppleIapGrant(APPLE_IAP_SUBSCRIPTION_ID))
    ) {
      return;
    }
    throw asPurchaseError(error);
  }
}

export async function purchaseAppleUsagePack(productId: string): Promise<void> {
  if (!(await ensureIapConnection())) {
    throw new Error("In-app purchases are unavailable on this device.");
  }
  if (!APPLE_USAGE_PRODUCT_IDS.includes(productId as (typeof APPLE_USAGE_PRODUCT_IDS)[number])) {
    throw new Error("Unknown usage pack.");
  }
  const pending = waitForPurchase(productId);
  try {
    await requestPurchase({
      request: { apple: { sku: productId } },
      type: "in-app",
    });
    const purchase = await pending.promise;
    await finalizePurchase(purchase, true);
  } catch (error) {
    pending.cancel();
    if (isMissingSkuError(error) && (await tryE2eAppleIapGrant(productId))) {
      return;
    }
    throw asPurchaseError(error);
  }
}

function isKnownUsagePack(productId: string): boolean {
  return APPLE_USAGE_PRODUCT_IDS.includes(
    productId as (typeof APPLE_USAGE_PRODUCT_IDS)[number],
  );
}

/**
 * Re-verify unfinished StoreKit transactions. Usage packs stay unfinished
 * until the server accepts them, so Restore has to include those too.
 */
export async function restoreApplePurchases(): Promise<number> {
  if (!(await ensureIapConnection())) {
    throw new Error("In-app purchases are unavailable on this device.");
  }
  const purchases = await getAvailablePurchases();
  let restored = 0;
  for (const purchase of purchases ?? []) {
    const consumable = isKnownUsagePack(purchase.productId);
    const subscription = purchase.productId === APPLE_IAP_SUBSCRIPTION_ID;
    if (!consumable && !subscription) continue;
    if (purchase.purchaseState === "pending") continue;
    try {
      await finalizePurchase(purchase, consumable);
      restored += 1;
    } catch {
      // continue other transactions
    }
  }
  return restored;
}
