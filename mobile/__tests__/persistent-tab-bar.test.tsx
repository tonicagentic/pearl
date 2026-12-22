import { fireEvent, render } from "@testing-library/react-native";
import type { BottomTabBarProps } from "expo-router/js-tabs";

import { PersistentTabBar } from "@/components/home/home-tab-bar";
import { HOME_OVERVIEW_PAGES } from "@/components/home/home-overview-pages";
import { tabGroupForPathname } from "@/src/tab-owned-href";

const mockDismissTo = jest.fn();
const mockNavigateToTab = jest.fn();
const mockEmit = jest.fn(() => ({ defaultPrevented: false }));
let mockPathname = "/finances";

jest.mock("expo-router", () => ({
  router: { dismissTo: (href: string) => mockDismissTo(href) },
  usePathname: () => mockPathname,
}));
jest.mock("@/src/chat-context", () => ({
  useActiveChatActions: () => ({ getActiveChatId: () => null, newChat: jest.fn() }),
}));
jest.mock("@/src/keyboard-motion", () => ({
  useKeyboardCovered: () => false,
  useTabKeyboardProgress: () => ({ value: 0 }),
}));
jest.mock("@/src/navigation-theme", () => ({
  usePearlScreenBackground: () => "#000",
}));
jest.mock("@/components/navigation/frosted-edge", () => ({
  FrostedEdge: () => null,
  usePearlFrostBlur: () => false,
}));
jest.mock("@/components/shell/dismiss-keyboard", () => ({ dismissKeyboard: jest.fn() }));
jest.mock("expo-haptics", () => ({ selectionAsync: async () => {} }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/components/ui/text", () => ({ Text: () => null }));

// Deliberately different from the visible order: selection must use route keys.
const props = {
  state: {
    index: 0,
    routes: [
      { name: "(workspace)", key: "workspace-1" },
      { name: "(feed)", key: "feed-2" },
      { name: "(home)", key: "home-3" },
      { name: "(projects)", key: "projects-4" },
    ],
  },
  emitter: { emit: mockEmit },
  navigateToTab: mockNavigateToTab,
} as unknown as BottomTabBarProps;

describe("persistent tab navigation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = "/finances";
  });

  it.each(HOME_OVERVIEW_PAGES)("keeps $root owned by $group", ({ root, group }) => {
    expect(tabGroupForPathname(root)).toBe(group);
  });

  it("selects the existing stack instead of navigating to its root", async () => {
    const view = await render(<PersistentTabBar {...props} />);
    await fireEvent.press(view.getByLabelText("Projects"));
    expect(mockNavigateToTab).toHaveBeenCalledWith("projects-4");
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("respects a prevented tab press", async () => {
    mockEmit.mockReturnValueOnce({ defaultPrevented: true });
    const view = await render(<PersistentTabBar {...props} />);
    await fireEvent.press(view.getByLabelText("Feed"));
    expect(mockNavigateToTab).not.toHaveBeenCalled();
  });

  it("only pops Workspace when reselected below its root", async () => {
    const view = await render(<PersistentTabBar {...props} />);
    await fireEvent.press(view.getByLabelText("Workspace"));
    expect(mockDismissTo).toHaveBeenCalledWith("/(drawer)/(tabs)/(workspace)/workspace");
    mockPathname = "/workspace";
    await view.rerender(<PersistentTabBar {...props} />);
    await fireEvent.press(view.getByLabelText("Workspace"));
    expect(mockDismissTo).toHaveBeenCalledTimes(1);
    expect(mockNavigateToTab).not.toHaveBeenCalled();
  });
});
