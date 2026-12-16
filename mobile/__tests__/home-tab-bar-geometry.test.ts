import {
  COMPOSER_CHIP,
  COMPOSER_SHELL_RADIUS,
} from "@/components/assistant-ui/elements/composer-morph";
import {
  HOME_TAB_PILL_HEIGHT,
  HOME_TAB_PILL_WIDTH,
  homeTabBarBottomPadding,
  tabIndexForX,
  tabPillOffset,
  tabProgressForX,
  tabSlotCenter,
  tabTrackGeometry,
} from "@/components/home/home-overview-pages";
import {
  HOME_TAB_BAR_COMPOSER_GAP,
  HOME_TAB_BAR_ROW,
  isTabBarHiddenForPath,
  tabBarInsetForPath,
} from "@/components/home/home-tab-bar-layout";
import { composerControlHitSlopInsets } from "@/components/ui/icon-button";

jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));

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

  it("uses 48pt row height, 66x44 capsule, and ~30pt bottom clearance on Face ID phones", () => {
    expect(HOME_TAB_BAR_ROW).toBe(48);
    expect(HOME_TAB_PILL_WIDTH).toBe(66);
    expect(HOME_TAB_PILL_HEIGHT).toBe(44);
    expect(homeTabBarBottomPadding(34)).toBe(28);
    expect(homeTabBarBottomPadding(0)).toBe(8);
    const capsuleBottomInset =
      homeTabBarBottomPadding(34) + (HOME_TAB_BAR_ROW - HOME_TAB_PILL_HEIGHT) / 2;
    expect(capsuleBottomInset).toBe(30);
  });

  it("centers the four-slot track with symmetric margins and contiguous touch slots", () => {
    // 393pt (iPhone 15/16 Pro): 40pt side margins, 313pt track, 78.25pt slots
    const pro = tabTrackGeometry(393);
    expect(pro.trackPadding).toBe(40);
    expect(pro.trackWidth).toBe(313);
    expect(pro.slotWidth).toBeCloseTo(78.25, 2);
    expect(tabSlotCenter(393, 0)).toBeCloseTo(79.125, 2);
    expect(tabSlotCenter(393, 1)).toBeCloseTo(157.375, 2);
    expect(tabSlotCenter(393, 2)).toBeCloseTo(235.625, 2);
    expect(tabSlotCenter(393, 3)).toBeCloseTo(313.875, 2);
    expect(tabSlotCenter(393, 0) + tabSlotCenter(393, 3)).toBeCloseTo(393, 2);

    // 375pt (SE / mini): exact 312pt track, 31.5pt side margins
    const mini = tabTrackGeometry(375);
    expect(mini.trackPadding).toBeCloseTo(31.5, 2);
    expect(mini.slotWidth).toBeCloseTo(78, 2);

    // Narrow 320pt: respects minimum 16pt side padding
    const narrow = tabTrackGeometry(320);
    expect(narrow.trackPadding).toBe(16);
    expect(narrow.slotWidth).toBeCloseTo(72, 2);

    // Pill offset centers the 66pt capsule in each slot
    expect(tabPillOffset({ rowWidth: 393, index: 0 })).toBeCloseTo(
      tabSlotCenter(393, 0) - HOME_TAB_PILL_WIDTH / 2,
      2,
    );
  });

  it("maps touch X positions to slot indexes and continuous progress", () => {
    expect(tabIndexForX(393, 0)).toBe(0);
    expect(tabIndexForX(393, 79)).toBe(0);
    expect(tabIndexForX(393, 157)).toBe(1);
    expect(tabIndexForX(393, 236)).toBe(2);
    expect(tabIndexForX(393, 314)).toBe(3);
    expect(tabIndexForX(393, 999)).toBe(3);

    expect(tabProgressForX(393, tabSlotCenter(393, 0))).toBeCloseTo(0, 5);
    expect(tabProgressForX(393, tabSlotCenter(393, 1))).toBeCloseTo(1, 5);
    expect(tabProgressForX(393, tabSlotCenter(393, 2))).toBeCloseTo(2, 5);
    expect(tabProgressForX(393, tabSlotCenter(393, 3))).toBeCloseTo(3, 5);
    expect(tabProgressForX(393, -20)).toBe(0);
    expect(tabProgressForX(393, 500)).toBe(3);
  });

  it("keeps collapsed composer and tab bar touch areas separated", () => {
    const collapsedShellPadding = 10;
    const collapsedComposerHeight = COMPOSER_CHIP + collapsedShellPadding * 2;
    expect(collapsedComposerHeight).toBe(56);
    expect(COMPOSER_SHELL_RADIUS).toBe(28);

    const visualGapToCapsule =
      HOME_TAB_BAR_COMPOSER_GAP + (HOME_TAB_BAR_ROW - HOME_TAB_PILL_HEIGHT) / 2;
    expect(visualGapToCapsule).toBe(12);

    // Bottom hitSlop stays inside the collapsed shell padding and never overlaps the tab row.
    expect(composerControlHitSlopInsets.bottom).toBeLessThanOrEqual(
      collapsedShellPadding,
    );
    expect(
      collapsedShellPadding + HOME_TAB_BAR_COMPOSER_GAP - composerControlHitSlopInsets.bottom,
    ).toBeGreaterThan(0);
  });
});
