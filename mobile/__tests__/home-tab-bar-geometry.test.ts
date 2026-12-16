import {
  HOME_TAB_BAR_ROW,
  isTabBarHiddenForPath,
  tabBarInsetForPath,
} from "@/components/home/home-tab-bar-layout";

describe("home tab bar geometry", () => {
  it("keeps tabs visible on home with an active thread", () => {
    expect(isTabBarHiddenForPath("/")).toBe(false);
  });

  it("hides tabs on pushed chat routes", () => {
    expect(isTabBarHiddenForPath("/chat")).toBe(true);
    expect(isTabBarHiddenForPath("/chat/extra")).toBe(true);
  });

  it("reserves tab row inset on home even when a thread is open", () => {
    expect(tabBarInsetForPath("/")).toBe(HOME_TAB_BAR_ROW);
  });

  it("clears inset on pushed chat", () => {
    expect(tabBarInsetForPath("/chat")).toBe(0);
  });
});