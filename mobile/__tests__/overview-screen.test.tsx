import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockNavigate = jest.fn();
const mockStartNewChatWithMessage = jest.fn();

jest.mock("expo-router", () => ({
  router: {
    push: (...args: unknown[]) => mockPush(...args),
    navigate: (...args: unknown[]) => mockNavigate(...args),
  },
  usePathname: () => "/",
  // Skip focus refetch loops so Jest can exit cleanly.
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({}),
}));

jest.mock("expo-router/react-navigation", () => ({
  useHeaderHeight: () => 0,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (component: unknown) => component,
}));

jest.mock("@/components/navigation/drawer-context", () => ({
  usePearlDrawerOptional: () => null,
}));

jest.mock("@/src/chat-context", () => ({
  useActiveChat: () => ({
    newChat: () => {},
    startNewChatWithMessage: (...args: unknown[]) =>
      mockStartNewChatWithMessage(...args),
  }),
}));

jest.mock("@/src/keyboard-controller", () => ({
  KeyboardController: { isVisible: () => false, dismiss: async () => {} },
  useKeyboardHandler: () => {},
}));

jest.mock("lucide-react-native", () => {
  const React = require("react");
  const StubIcon = React.forwardRef(() => null);
  StubIcon.displayName = "StubIcon";
  return new Proxy(
    {},
    {
      get: (_target, name) => {
        if (typeof name !== "string") return undefined;
        if (name === "__esModule") return false;
        return StubIcon;
      },
    },
  );
});

jest.mock("@/src/auth", () => ({
  useAuth: () => ({ viewerName: "Alex Tester" }),
}));

jest.mock("@/src/network-status", () => ({
  useNetworkStatus: () => ({ offline: false }),
}));

jest.mock("@/src/navigation-theme", () => ({
  usePearlForeground: () => "#111111",
  usePearlScreenBackground: () => "#000000",
}));

jest.mock("@/components/goals/goals-hub-body", () => {
  const { Text } = require("react-native");
  return {
    GoalsHubBody: () => <Text>Active goals</Text>,
  };
});

jest.mock("@/components/jobs/jobs-hub-body", () => {
  const { Text } = require("react-native");
  return {
    JobsHubBody: () => <Text>Jobs body</Text>,
  };
});

import { resetHomeOverviewIndex } from "@/components/home/home-overview-context";
import {
  homeOverviewIndexForKey,
  tabPillOffset,
} from "@/components/home/home-overview-pages";
import { TrackScreen } from "@/components/home/track-screen";

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });
}

describe("Overview screen UI", () => {
  let client: QueryClient;

  beforeEach(() => {
    mockPush.mockClear();
    mockNavigate.mockClear();
    mockStartNewChatWithMessage.mockClear();
    resetHomeOverviewIndex();
    client = createClient();
  });

  afterEach(() => {
    client.clear();
    screen.unmount();
  });

  it("renders New chat by default with the tab bar", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Good (morning|afternoon|evening), Alex/)).toBeTruthy();
    expect(screen.getByText("Connect your email")).toBeTruthy();
    expect(screen.getByText("Create your first goal")).toBeTruthy();
    expect(screen.getByText("Connect your bank accounts")).toBeTruthy();
    expect(screen.getByText("Jobs (persistent threads)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New chat" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Jobs" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Goals" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "More" })).toBeTruthy();
    expect(screen.queryByText("Jobs body")).toBeNull();
    expect(screen.queryByText("Active goals")).toBeNull();
    // Unified Tasks view was removed from mobile.
    expect(screen.queryByText("Tasks")).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: "Connect your email" }),
    );
    expect(mockPush).toHaveBeenCalledWith("/settings/email");

    await fireEvent.press(
      screen.getByRole("button", { name: "Connect your bank accounts" }),
    );
    expect(mockPush).toHaveBeenCalledWith("/settings/money/bank-feeds");

    await fireEvent.press(
      screen.getByRole("button", {
        name: "Start job: I want to add a feature to the mobile app.",
      }),
    );
    expect(mockStartNewChatWithMessage).toHaveBeenCalledWith(
      "I want to add a feature to the mobile app.",
    );
    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/chat",
      params: { mode: "job" },
    });
  });

  it("hides the greeting on Jobs and switches to Goals and More", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    fireEvent.press(screen.getByRole("button", { name: "Jobs" }));
    await waitFor(() => {
      expect(screen.getByText("Jobs body")).toBeTruthy();
    });
    expect(screen.queryByText(/Good (morning|afternoon|evening), Alex/)).toBeNull();

    fireEvent.press(screen.getByRole("button", { name: "Goals" }));
    await waitFor(() => {
      expect(screen.getByText("Active goals")).toBeTruthy();
    });

    fireEvent.press(screen.getByRole("button", { name: "More" }));
    await waitFor(() => {
      expect(screen.getByText("Projects")).toBeTruthy();
    });
    expect(screen.getByText("Automations")).toBeTruthy();
    expect(screen.getByText("Library")).toBeTruthy();
    // Unified Tasks and custom agents were removed from mobile More.
    expect(screen.queryByText("Tasks")).toBeNull();
    expect(screen.queryByText("Agents")).toBeNull();
    expect(screen.queryByText("Active goals")).toBeNull();

    fireEvent.press(screen.getByRole("button", { name: "Projects" }));
    expect(mockNavigate).toHaveBeenCalledWith("/projects");
  });
});

describe("home tab pill geometry", () => {
  it("computes sliding pill offsets for evenly spaced tabs", () => {
    expect(homeOverviewIndexForKey("chat")).toBe(0);
    expect(homeOverviewIndexForKey("jobs")).toBe(1);
    expect(homeOverviewIndexForKey("goals")).toBe(2);
    expect(homeOverviewIndexForKey("more")).toBe(3);
    expect(tabPillOffset({ rowWidth: 400, index: 0, pillWidth: 48 })).toBe(26);
    expect(tabPillOffset({ rowWidth: 400, index: 1, pillWidth: 48 })).toBe(126);
    expect(tabPillOffset({ rowWidth: 0, index: 2 })).toBe(0);
  });
});
