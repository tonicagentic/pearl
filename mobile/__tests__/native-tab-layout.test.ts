import {
  homeChatComposerClosedBottom,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar-layout";
import {
  BOTTOM_CHROME_FADE,
  NATIVE_TAB_BAR_CLEARANCE,
  composerFrostSolidHeight,
  nativeTabFloatingBottom,
  nativeTabOverlayClearance,
} from "@/components/navigation/native-tab-layout";

describe("route-backed custom tab layout", () => {
  it("reserves the tab row and indicator padding once for workspace hubs", () => {
    expect(homeTabBarHeight(0)).toBe(48 + 8);
    expect(homeTabBarHeight(34)).toBe(48 + 28);
  });

  it("keeps floating controls above the custom tabs and safe area", () => {
    expect(nativeTabFloatingBottom(0, "ios")).toBe(
      8 + NATIVE_TAB_BAR_CLEARANCE,
    );
    expect(nativeTabFloatingBottom(34, "ios")).toBe(
      34 + NATIVE_TAB_BAR_CLEARANCE,
    );
    expect(nativeTabFloatingBottom(24, "android")).toBe(
      24 + NATIVE_TAB_BAR_CLEARANCE,
    );
    expect(nativeTabOverlayClearance("android")).toBe(
      NATIVE_TAB_BAR_CLEARANCE,
    );
  });

  it("adds composer frost clearance when custom tabs need it", () => {
    const withoutTabs = composerFrostSolidHeight(34, 0, BOTTOM_CHROME_FADE);
    const withTabs = composerFrostSolidHeight(
      34,
      NATIVE_TAB_BAR_CLEARANCE,
      BOTTOM_CHROME_FADE,
    );
    expect(withTabs).toBeGreaterThan(withoutTabs);
    expect(withTabs).toBeGreaterThanOrEqual(homeChatComposerClosedBottom(34));
    expect(withTabs).toBeGreaterThanOrEqual(homeTabBarHeight(34));
  });
});
