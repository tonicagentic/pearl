import { Platform } from "react-native";

import {
  purchaseAppleSubscription,
  purchaseAppleUsagePack,
  restoreApplePurchases,
  teardownIapConnection,
} from "../src/iap";
import { APPLE_IAP_SUBSCRIPTION_ID } from "../src/iap-products";

type PurchaseListener = (purchase: Record<string, unknown>) => void;
type ErrorListener = (error: Record<string, unknown>) => void;

const mockListeners: {
  updated: PurchaseListener[];
  errored: ErrorListener[];
} = { updated: [], errored: [] };

jest.mock("expo-iap", () => ({
  initConnection: jest.fn(async () => true),
  endConnection: jest.fn(async () => undefined),
  fetchProducts: jest.fn(async () => []),
  finishTransaction: jest.fn(async () => undefined),
  getAvailablePurchases: jest.fn(async () => []),
  purchaseUpdatedListener: (cb: PurchaseListener) => {
    mockListeners.updated.push(cb);
    return {
      remove: () => {
        mockListeners.updated = mockListeners.updated.filter((item) => item !== cb);
      },
    };
  },
  purchaseErrorListener: (cb: ErrorListener) => {
    mockListeners.errored.push(cb);
    return {
      remove: () => {
        mockListeners.errored = mockListeners.errored.filter((item) => item !== cb);
      },
    };
  },
  requestPurchase: jest.fn(),
}));

jest.mock("@/src/eve-transport", () => ({
  AGENT_URL: "https://pearl.test",
  getAuthCookie: () => "session-token",
}));

const iap = jest.requireMock("expo-iap") as {
  finishTransaction: jest.Mock;
  getAvailablePurchases: jest.Mock;
  requestPurchase: jest.Mock;
};

function purchase(overrides: Record<string, unknown> = {}) {
  return {
    productId: APPLE_IAP_SUBSCRIPTION_ID,
    purchaseToken: "signed-jws",
    purchaseState: "purchased",
    ...overrides,
  };
}

beforeEach(async () => {
  Object.assign(Platform, { OS: "ios" });
  mockListeners.updated = [];
  mockListeners.errored = [];
  iap.finishTransaction.mockClear();
  iap.requestPurchase.mockReset();
  iap.getAvailablePurchases.mockReset();
  iap.getAvailablePurchases.mockResolvedValue([]);
  await teardownIapConnection();
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true }),
  })) as unknown as typeof fetch;
});

describe("StoreKit purchases", () => {
  it("verifies the JWS and then finishes a subscription", async () => {
    iap.requestPurchase.mockImplementation(async () => {
      mockListeners.updated[0]?.(purchase());
    });

    await purchaseAppleSubscription();

    expect(global.fetch).toHaveBeenCalledWith(
      "https://pearl.test/api/billing/apple/verify",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ signedTransaction: "signed-jws" }),
      }),
    );
    expect(iap.finishTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ isConsumable: false }),
    );
  });

  it("does not finish a transaction the server rejects", async () => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: "bad jws" }),
    })) as unknown as typeof fetch;
    iap.requestPurchase.mockImplementation(async () => {
      mockListeners.updated[0]?.(purchase());
    });

    await expect(purchaseAppleSubscription()).rejects.toThrow("bad jws");
    expect(iap.finishTransaction).not.toHaveBeenCalled();
  });

  it("does not finish a purchase that is still waiting for approval", async () => {
    iap.requestPurchase.mockImplementation(async () => {
      mockListeners.updated[0]?.(purchase({ purchaseState: "pending" }));
    });

    await expect(purchaseAppleSubscription()).rejects.toThrow(/waiting for approval/);
    expect(iap.finishTransaction).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("grants the local e2e product when StoreKit cannot find the SKU", async () => {
    iap.requestPurchase.mockRejectedValue({
      code: "sku-not-found",
      message: "Requested product could not be found",
    });

    await purchaseAppleSubscription();

    expect(global.fetch).toHaveBeenCalledWith(
      "https://pearl.test/api/e2e/apple-iap",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ productId: APPLE_IAP_SUBSCRIPTION_ID }),
      }),
    );
    expect(iap.finishTransaction).not.toHaveBeenCalled();
    expect(mockListeners.updated).toHaveLength(0);
  });

  it("does not grant an e2e product when the person cancels", async () => {
    iap.requestPurchase.mockImplementation(async () => {
      mockListeners.errored[0]?.({
        code: "user-cancelled",
        message: "Purchase cancelled",
        productId: APPLE_IAP_SUBSCRIPTION_ID,
      });
    });

    await expect(purchaseAppleSubscription()).rejects.toThrow(/cancelled/i);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("drops the StoreKit listener when the store throws", async () => {
    iap.requestPurchase.mockRejectedValue(new Error("store down"));

    await expect(purchaseAppleSubscription()).rejects.toThrow("store down");
    expect(mockListeners.updated).toHaveLength(0);
    expect(mockListeners.errored).toHaveLength(0);
  });

  it("rejects an unknown usage pack before talking to the store", async () => {
    await expect(purchaseAppleUsagePack("pearl_monthly_10")).rejects.toThrow(
      "Unknown usage pack.",
    );
    expect(iap.requestPurchase).not.toHaveBeenCalled();
  });

  it("restores an unfinished usage pack and skips unrelated products", async () => {
    iap.getAvailablePurchases.mockResolvedValue([
      purchase({
        productId: "pearl_usage_10",
        purchaseToken: "pack-jws",
      }),
      purchase({ productId: "someone_else", purchaseToken: "other" }),
      purchase({
        productId: "pearl_usage_25",
        purchaseToken: "pending-jws",
        purchaseState: "pending",
      }),
    ]);

    await expect(restoreApplePurchases()).resolves.toBe(1);
    expect(iap.finishTransaction).toHaveBeenCalledTimes(1);
    expect(iap.finishTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        isConsumable: true,
        purchase: expect.objectContaining({ productId: "pearl_usage_10" }),
      }),
    );
  });
});
