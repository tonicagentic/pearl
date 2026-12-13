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
  });

  it("preserves normal deep links untouched", () => {
    expect(
      redirectSystemPath({
        path: "pearl:///settings/plugins/vercel",
        initial: false,
      }),
    ).toBe("pearl:///settings/plugins/vercel");
  });
});
