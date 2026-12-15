import { act, renderHook } from "@testing-library/react-native";
import { AuthProvider, useAuth } from "@/src/auth";
import { fetchBillingStatus, type MobileBillingStatus } from "@/src/billing-client";
import { setAuthCookie } from "@/src/eve-transport";

jest.mock("@/src/billing-client", () => ({ fetchBillingStatus: jest.fn() }));
jest.mock("@/src/eve-transport", () => {
  let credential: string | null = null;
  return {
    AGENT_URL: "https://test.invalid",
    getAuthCookie: () => credential,
    setAuthCookie: (value: string | null) => { credential = value; },
    restoreAgentUrl: async () => {},
  };
});
jest.mock("@/src/session-store", () => ({
  loadSession: async () => ({ cookie: "current", userId: "a" }),
  onSessionInvalid: () => () => {},
}));
jest.mock("@/src/local-data-wipe", () => ({ sweepTempCacheFiles: () => {} }));
jest.mock("@/src/media-disk-cache", () => ({ setMediaCacheAccountScope: () => {} }));
jest.mock("@/src/offline/store", () => ({}));
jest.mock("@/src/push-notifications", () => ({}));
jest.mock("@/src/social-auth", () => ({}));

afterEach(() => {
  jest.restoreAllMocks();
  setAuthCookie(null);
});

test("a confirmed denial survives failed and stale refreshes without locking the workspace", async () => {
  jest.spyOn(global, "fetch").mockRejectedValue(new Error("offline"));
  const status = jest.mocked(fetchBillingStatus).mockResolvedValue(null);
  const { result } = await renderHook(() => useAuth(), { wrapper: AuthProvider });
  expect(result.current.signedIn).toBe(true);
  expect(result.current.billingReady).toBe(true);

  const allowed = { enabled: true, allowed: true } as MobileBillingStatus;
  let finish!: (value: MobileBillingStatus) => void;
  status.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const stale = result.current.refreshGuestGate();
  await act(async () => {
    await result.current.refreshGuestGate("denied");
    finish(allowed);
    await stale;
  });
  expect(result.current.billingReady).toBe(false);
  expect(result.current.signedIn).toBe(true);

  status.mockResolvedValueOnce(allowed);
  await act(async () => { await result.current.refreshGuestGate(); });
  expect(result.current.billingReady).toBe(true);
  setAuthCookie("different session");
  await act(async () => { await result.current.refreshGuestGate("denied"); });
  expect(result.current.billingReady).toBe(true);
});
