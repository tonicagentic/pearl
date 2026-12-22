import { redirectSystemPath } from "@/app/+native-intent";

describe("redirectSystemPath", () => {
  it("stays on the active screen when returning from mobile OAuth while running", () => {
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/connections/mobile-return?id=vercel",
        initial: false,
      }),
    ).toBeNull();
  });

  it("opens the specific plugin detail on cold launch from mobile OAuth return", () => {
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/connections/mobile-return?id=github",
        initial: true,
      }),
    ).toBe("/settings/plugins/github");
  });

  it("restores the exact route on cold launch when returnPath is provided", () => {
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/connections/mobile-return?id=gmail&returnPath=%2Fchat",
        initial: true,
      }),
    ).toBe("/chat");
  });

  it("falls back to Connections index when mobile OAuth return id is missing or unsafe", () => {
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/connections/mobile-return",
        initial: true,
      }),
    ).toBe("/settings/plugins");
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/connections/mobile-return?id=../evil",
        initial: true,
      }),
    ).toBe("/settings/plugins");
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/connections/mobile-return?id=github&returnPath=//evil",
        initial: true,
      }),
    ).toBe("/settings/plugins/github");
  });

  it("preserves normal deep links untouched", () => {
    expect(
      redirectSystemPath({
        path: "pearl:///settings/plugins/vercel",
        initial: false,
      }),
    ).toBe("pearl:///settings/plugins/vercel");
  });

  it("normalizes universal and custom-scheme email verification links", () => {
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/verify-email?token=one-time-token",
        initial: true,
      }),
    ).toBe("/verify-email?token=one-time-token");
    expect(
      redirectSystemPath({
        path: "pearl://verify-email?token=one-time-token",
        initial: true,
      }),
    ).toBe("/verify-email?token=one-time-token");
  });

  it("routes malformed verification links to explicit recovery", () => {
    expect(
      redirectSystemPath({
        path: "https://pearl.diy/verify-email",
        initial: true,
      }),
    ).toBe("/verify-email");
  });
});
