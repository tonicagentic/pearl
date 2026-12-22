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
    ).toBe("/(drawer)/(tabs)/(home)/chat");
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

  it.each([
    ["pearl:///wiki", "/(drawer)/(tabs)/(workspace)/wiki"],
    [
      "pearl:///projects/p-1?from=link#files",
      "/(drawer)/(tabs)/(projects)/projects/p-1?from=link#files",
    ],
    [
      "https://pearl.diy/tasks/t-1?from=notification",
      "/(drawer)/(tabs)/(workspace)/tasks/t-1?from=notification",
    ],
    ["https://pearl.diy/", "/(drawer)/(tabs)/(home)"],
  ])("selects the owning native tab for direct link %s", (path, expected) => {
    expect(redirectSystemPath({ path, initial: true })).toBe(expected);
    expect(redirectSystemPath({ path, initial: false })).toBe(expected);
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
