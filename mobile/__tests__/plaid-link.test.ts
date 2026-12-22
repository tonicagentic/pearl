import { Alert } from "react-native";

import { openPlaidLink } from "@/src/plaid-link";

const mockOpen = jest.fn();
const mockCreatePlaidLinkSession = jest.fn();

jest.mock("@/src/posthog", () => ({ pauseMobileReplay: jest.fn(), resumeMobileReplay: jest.fn() }));
jest.mock("react-native-plaid-link-sdk", () => ({
  createPlaidLinkSession: (...args: unknown[]) =>
    mockCreatePlaidLinkSession(...args),
}));

beforeEach(() => {
  mockOpen.mockReset().mockResolvedValue(undefined);
  mockCreatePlaidLinkSession.mockReset().mockResolvedValue({
    open: mockOpen,
  });
});

describe("openPlaidLink", () => {
  it("creates a v13 Plaid Link session and opens it", async () => {
    const onSuccess = jest.fn();
    const onExit = jest.fn();

    const opened = await openPlaidLink({
      linkToken: "link-production-abc",
      onSuccess,
      onExit,
    });

    expect(opened).toBe(true);
    expect(mockCreatePlaidLinkSession).toHaveBeenCalledTimes(1);
    const config = mockCreatePlaidLinkSession.mock.calls[0][0] as {
      token: string;
      onSuccess: (result: {
        publicToken: string;
        metadata?: { institution?: { name?: string } };
      }) => void;
      onExit: () => void;
      onEvent: () => void;
    };
    expect(config.token).toBe("link-production-abc");
    expect(mockOpen).toHaveBeenCalledWith(false);

    config.onSuccess({
      publicToken: "public-token-123",
      metadata: { institution: { name: "Chase" } },
    });
    expect(onSuccess).toHaveBeenCalledWith("public-token-123", "Chase");

    config.onExit();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("alerts with the actual error and invokes onExit when session creation fails", async () => {
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const onExit = jest.fn();
    mockCreatePlaidLinkSession.mockRejectedValueOnce(
      new Error("Invalid link token"),
    );

    const opened = await openPlaidLink({
      linkToken: "bad-token",
      onSuccess: jest.fn(),
      onExit,
    });

    expect(opened).toBe(false);
    expect(alertSpy).toHaveBeenCalledWith("Plaid Link", "Invalid link token");
    expect(onExit).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });
});
