import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";

import {
  resetHomeOverviewIndex,
  setHomeOverviewPage,
} from "@/components/home/home-overview-context";
import { tabSlotCenter } from "@/components/home/home-overview-pages";
import {
  HomeTabBar,
  HomeTabBarScrubOverlay,
  PersistentTabBar,
} from "@/components/home/home-tab-bar";
import {
  getTabScrubState,
  isCommittedHomePage,
  resetTabScrubState,
} from "@/components/home/home-tab-scrub-store";

type GestureHandlers = {
  onStart?: (event: { x: number }) => void;
  onUpdate?: (event: { x: number }) => void;
  onEnd?: (event: { x: number }, success?: boolean) => void;
  onFinalize?: (event: { x: number }, success: boolean) => void;
};

let mockHold: GestureHandlers = {};
let mockPan: GestureHandlers = {};
let mockPathname = "/";
const mockNavigate = jest.fn();
const mockNewChat = jest.fn();
const mockFocusComposer = jest.fn();
let mockActiveChatId: string | null = null;

jest.mock("react-native-gesture-handler", () => {
  const makeBuilder = (target: () => GestureHandlers) => {
    const api: Record<string, unknown> = {
      runOnJS: () => api,
      minDuration: () => api,
      maxDistance: () => api,
      activeOffsetX: () => api,
      failOffsetY: () => api,
      onStart: (fn: GestureHandlers["onStart"]) => {
        target().onStart = fn;
        return api;
      },
      onUpdate: (fn: GestureHandlers["onUpdate"]) => {
        target().onUpdate = fn;
        return api;
      },
      onEnd: (fn: GestureHandlers["onEnd"]) => {
        target().onEnd = fn;
        return api;
      },
      onFinalize: (fn: GestureHandlers["onFinalize"]) => {
        target().onFinalize = fn;
        return api;
      },
    };
    return api;
  };
  return {
    GestureDetector: ({ children }: { readonly children: unknown }) => children,
    Gesture: {
      LongPress: () => makeBuilder(() => mockHold),
      Pan: () => makeBuilder(() => mockPan),
      Simultaneous: (...gestures: unknown[]) => gestures,
    },
  };
});

jest.mock("expo-router", () => ({
  router: { navigate: (...args: unknown[]) => mockNavigate(...args) },
  usePathname: () => mockPathname,
}));
jest.mock("expo-haptics", () => ({
  selectionAsync: jest.fn(async () => {}),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 34 }),
}));
jest.mock("@/components/home/home-walkthrough", () => ({
  WalkthroughHost: jest.requireActual("react-native").View,
}));
jest.mock("@/components/navigation/drawer-context", () => ({
  usePearlDrawerOptional: () => null,
}));
jest.mock("@/components/shell/dismiss-keyboard", () => ({
  dismissKeyboard: jest.fn(),
}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({
  HomeIcon: "HomeIcon",
  ProjectsNavIcon: "ProjectsNavIcon",
  TargetIcon: "TargetIcon",
  LayoutGridIcon: "LayoutGridIcon",
}));
jest.mock("@/src/chat-context", () => ({
  useActiveChat: () => ({ activeChatId: mockActiveChatId }),
  useActiveChatActions: () => ({ newChat: mockNewChat }),
}));
jest.mock("@/src/composer-input-focus", () => ({
  focusComposerInput: () => mockFocusComposer(),
}));
jest.mock("@/src/keyboard-motion", () => ({
  useTabKeyboardProgress: () => ({ value: 0 }),
  useKeyboardCovered: () => false,
}));
jest.mock("@/src/navigation-theme", () => ({
  usePearlScreenBackground: () => "#181818",
}));

beforeEach(() => {
  mockHold = {};
  mockPan = {};
  mockPathname = "/";
  mockActiveChatId = null;
  resetHomeOverviewIndex();
  resetTabScrubState();
  jest.clearAllMocks();
});

afterEach(() => {
  resetTabScrubState();
});

async function layoutRow(width = 393) {
  await fireEvent(screen.getByTestId("home-tab-bar-track"), "layout", {
    nativeEvent: { layout: { width, height: 48, x: 0, y: 0 } },
  });
}

describe("home tab bar tap, hold-preview, and drag-scrub", () => {
  it("keeps scrub preview inactive on quick tap", async () => {
    const onSelect = jest.fn();
    await render(<HomeTabBar onSelectTab={onSelect} />);
    await layoutRow(393);

    await fireEvent.press(screen.getByLabelText("Projects"));

    expect(onSelect).toHaveBeenCalledWith("jobs");
    expect(getTabScrubState()).toEqual({
      active: false,
      hoveredPage: null,
      lastHoveredPage: "chat",
      onCommittedPage: false,
    });
  });

  it("drives preview overlay state, tooltip label, haptics, and commit across a drag-scrub", async () => {
    const onSelect = jest.fn();
    await render(
      <>
        <HomeTabBarScrubOverlay />
        <HomeTabBar onSelectTab={onSelect} />
      </>,
    );
    await layoutRow(393);

    // Start scrub on Jobs (inactive tab from Home)
    await act(async () => {
      mockPan.onStart?.({ x: tabSlotCenter(393, 1) });
    });

    expect(getTabScrubState()).toEqual({
      active: true,
      hoveredPage: "jobs",
      lastHoveredPage: "jobs",
      onCommittedPage: false,
    });
    expect(screen.getByText("Projects")).toBeTruthy();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

    // Drag across to Goals
    await act(async () => {
      mockPan.onUpdate?.({ x: tabSlotCenter(393, 2) });
    });
    expect(getTabScrubState()).toEqual({
      active: true,
      hoveredPage: "goals",
      lastHoveredPage: "goals",
      onCommittedPage: false,
    });
    expect(screen.getByText("Goals")).toBeTruthy();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);

    // Drag back onto committed Home tab -> live screen dim (onCommittedPage: true)
    await act(async () => {
      mockPan.onUpdate?.({ x: tabSlotCenter(393, 0) });
    });
    expect(getTabScrubState()).toEqual({
      active: true,
      hoveredPage: "chat",
      lastHoveredPage: "chat",
      onCommittedPage: true,
    });
    expect(screen.getByText("Home")).toBeTruthy();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(3);

    // Drag onto Workspace and release -> commits "more" once and resets scrub state
    await act(async () => {
      mockPan.onUpdate?.({ x: tabSlotCenter(393, 3) });
      mockPan.onEnd?.({ x: tabSlotCenter(393, 3) }, true);
      // Simultaneous hold ending after pan must not double-commit.
      mockHold.onEnd?.({ x: tabSlotCenter(393, 3) }, true);
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("more", "scrub");
    expect(getTabScrubState()).toEqual({
      active: false,
      hoveredPage: null,
      lastHoveredPage: "more",
      onCommittedPage: false,
    });
  });

  it("dismisses preview without switching when a scrub gesture is cancelled", async () => {
    const onSelect = jest.fn();
    await render(<HomeTabBar onSelectTab={onSelect} />);
    await layoutRow(393);

    await act(async () => {
      mockHold.onStart?.({ x: tabSlotCenter(393, 2) });
    });
    expect(getTabScrubState().hoveredPage).toBe("goals");

    await act(async () => {
      mockHold.onFinalize?.({ x: tabSlotCenter(393, 2) }, false);
    });

    expect(onSelect).not.toHaveBeenCalled();
    expect(getTabScrubState().active).toBe(false);
  });

  it("treats releasing a scrub on the already-active chat tab as a no-op while quick tap still focuses", async () => {
    await render(<PersistentTabBar />);
    await layoutRow(393);

    // Hold and release back on Chat -> no keyboard focus, no reset
    await act(async () => {
      mockHold.onStart?.({ x: tabSlotCenter(393, 0) });
      mockHold.onEnd?.({ x: tabSlotCenter(393, 0) }, true);
    });
    expect(mockFocusComposer).not.toHaveBeenCalled();
    expect(mockNewChat).not.toHaveBeenCalled();

    // Flush the post-scrub press-suppression tick, then quick-tap Chat -> focuses composer
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await fireEvent.press(screen.getByLabelText("New chat"));
    expect(mockFocusComposer).toHaveBeenCalledTimes(1);
  });

  it("marks hovered home tabs as inactive when scrubbing from a non-home route", () => {
    setHomeOverviewPage("chat");
    expect(isCommittedHomePage("/", "chat", "chat")).toBe(true);
    expect(isCommittedHomePage("/", "chat", "jobs")).toBe(false);
    expect(isCommittedHomePage("/projects", "chat", "chat")).toBe(false);
  });
});
