import {
  fetchAppleSyncStatus,
  syncEnabledAppleSources,
} from "../src/apple-sync";
import { setAuthCookie } from "../src/eve-transport";

describe("apple-sync auth headers", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    setAuthCookie(null);
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("sends Authorization: Bearer instead of a raw cookie header", async () => {
    setAuthCookie("test-bearer-token-123");
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        sources: {
          calendar: {
            kind: "calendar",
            enabled: false,
            lastSyncedAt: null,
            lastSyncedDevice: { deviceId: null, deviceName: null },
            selectedSourceIds: [],
            itemCount: 0,
          },
          reminders: {
            kind: "reminders",
            enabled: false,
            lastSyncedAt: null,
            lastSyncedDevice: { deviceId: null, deviceName: null },
            selectedSourceIds: [],
            itemCount: 0,
          },
          contacts: {
            kind: "contacts",
            enabled: false,
            lastSyncedAt: null,
            lastSyncedDevice: { deviceId: null, deviceName: null },
            selectedSourceIds: [],
            itemCount: 0,
          },
        },
        pendingActions: [],
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await fetchAppleSyncStatus();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer test-bearer-token-123");
    expect(headers.cookie).toBeUndefined();
  });

  it("skips foreground sync when no bearer credential is loaded", async () => {
    setAuthCookie(null);
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    await syncEnabledAppleSources({ force: true });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
