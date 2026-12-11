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
  useActiveChat: () => ({ newChat: () => {} }),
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

jest.mock("@/components/home/agents-hub-body", () => {
  const ReactLocal = require("react");
  const { Pressable, Text, View } = require("react-native");
  const { router } = require("expo-router");
  return {
    AgentsHubBody: () =>
      ReactLocal.createElement(
        View,
        null,
        ReactLocal.createElement(Text, null, "2 agents."),
        ReactLocal.createElement(
          Pressable,
          {
            accessibilityLabel: "Researcher",
            onPress: () => router.push("/agent/a1"),
          },
          ReactLocal.createElement(Text, null, "Researcher"),
        ),
        ReactLocal.createElement(Text, null, "Writer"),
      ),
  };
});

import { resetHomeOverviewIndex } from "@/components/home/home-overview-context";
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
    expect(screen.getByRole("button", { name: "New chat" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Agents" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Goals" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "More" })).toBeTruthy();
    expect(screen.queryByText("2 agents.")).toBeNull();
    expect(screen.queryByText("Active goals")).toBeNull();
    // Tasks lives in More, not on the home surface.
    expect(screen.queryByText("Tasks")).toBeNull();
  });

  it("hides the greeting on Agents and switches to Goals and More", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    fireEvent.press(screen.getByRole("button", { name: "Agents" }));
    await waitFor(() => {
      expect(screen.getByText("2 agents.")).toBeTruthy();
    });
    expect(screen.queryByText(/Good (morning|afternoon|evening), Alex/)).toBeNull();
    expect(screen.getByText("Researcher")).toBeTruthy();
    expect(screen.getByText("Writer")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Goals" }));
    await waitFor(() => {
      expect(screen.getByText("Active goals")).toBeTruthy();
    });

    fireEvent.press(screen.getByRole("button", { name: "More" }));
    await waitFor(() => {
      expect(screen.getByText("Tasks")).toBeTruthy();
    });
    expect(screen.getByText("Automations")).toBeTruthy();
    expect(screen.getByText("Library")).toBeTruthy();
    expect(screen.queryByText("Active goals")).toBeNull();

    fireEvent.press(screen.getByRole("button", { name: "Tasks" }));
    expect(mockNavigate).toHaveBeenCalledWith("/tasks");
  });

  it("opens an agent on the home stack from Overview", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    fireEvent.press(screen.getByRole("button", { name: "Agents" }));
    await waitFor(() => {
      expect(screen.getByText("Researcher")).toBeTruthy();
    });

    fireEvent.press(screen.getByLabelText(/Researcher/));
    expect(mockPush).toHaveBeenCalledWith("/agent/a1");
  });
});
