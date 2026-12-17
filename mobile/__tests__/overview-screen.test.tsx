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
const mockAuthState: {
  viewerName: string | null;
  viewerProfileReady?: boolean;
  signedIn?: boolean;
  isAnonymous?: boolean;
} = { viewerName: "Alex Tester", viewerProfileReady: true };
const mockListMailboxes = jest.fn();
const mockFetchAllGoals = jest.fn();
const mockFetchFinanceAccounts = jest.fn();

jest.mock("@assistant-ui/react-native", () => ({
  useAui: () => ({
    composer: {
      setText: jest.fn(),
      send: jest.fn(),
    },
  }),
}));

jest.mock("@/src/mailboxes-client", () => ({
  listMailboxes: (...args: unknown[]) => mockListMailboxes(...args),
}));

jest.mock("@/src/goals-client", () => ({
  fetchAllGoals: (...args: unknown[]) => mockFetchAllGoals(...args),
}));

jest.mock("@/src/finances-client", () => ({
  fetchFinanceAccounts: (...args: unknown[]) =>
    mockFetchFinanceAccounts(...args),
}));

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light" },
}));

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

jest.mock("@/components/ui/icons", () => {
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
  useAuth: () => mockAuthState,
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

jest.mock("@/components/projects/projects-sessions-hub", () => {
  const { Text } = require("react-native");
  return {
    ProjectsSessionsHub: () => <Text>Projects body</Text>,
  };
});

import {
  JOB_EXAMPLE_PROMPTS,
  JobExamplesWelcome,
  NewChatWelcome,
} from "@/components/home/home-new-chat-welcome";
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
    mockListMailboxes.mockReset();
    mockFetchAllGoals.mockReset();
    mockFetchFinanceAccounts.mockReset();
    mockFetchFinanceAccounts.mockResolvedValue({ accounts: [], feeds: [] });
    mockAuthState.viewerName = "Alex Tester";
    mockAuthState.viewerProfileReady = true;
    mockAuthState.signedIn = undefined;
    mockAuthState.isAnonymous = undefined;
    resetHomeOverviewIndex();
    client = createClient();
  });

  afterEach(() => {
    client.clear();
    screen.unmount();
  });

  it("renders the chat empty state with the time-of-day greeting", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Good (morning|afternoon|evening), Alex/)).toBeTruthy();
    expect(screen.queryByText("Get set up")).toBeNull();
    expect(screen.queryByText("Connect your email")).toBeNull();
    expect(screen.queryByText("Create your first goal")).toBeNull();
    expect(screen.queryByText("Connect your bank accounts")).toBeNull();
    expect(screen.queryByText("See what you can do")).toBeNull();
    expect(screen.queryByText("Temporary chat")).toBeNull();
    expect(screen.queryByText("New job")).toBeNull();
    expect(screen.getByRole("button", { name: "New chat" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Projects" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Goals" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Workspace" })).toBeTruthy();
    expect(screen.queryByText("Projects body")).toBeNull();
    expect(screen.queryByText("Active goals")).toBeNull();
    // Unified Tasks view was removed from mobile.
    expect(screen.queryByText("Tasks")).toBeNull();
  });

  it("renders only the greeting in NewChatWelcome regardless of setup completion", async () => {
    mockAuthState.signedIn = true;
    mockAuthState.isAnonymous = false;

    await render(
      <QueryClientProvider client={client}>
        <NewChatWelcome />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Good (morning|afternoon|evening), Alex/)).toBeTruthy();
    expect(screen.getByText("What can I help you with?")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Start a background job" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start a job" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Research" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Help me draft" })).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: "Start a background job" }),
    );
    expect(screen.getByRole("button", { name: "Start a job" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Research" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Help me draft" })).toBeTruthy();

    await fireEvent.press(
      screen.getByRole("button", { name: "Close suggestions" }),
    );
    expect(screen.queryByRole("button", { name: "Start a job" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Start a background job" }),
    ).toBeTruthy();
    expect(screen.queryByText("Get set up")).toBeNull();
    expect(screen.queryByText("Connect your email")).toBeNull();
    expect(screen.queryByText("Create your first goal")).toBeNull();
    expect(screen.queryByText("Connect your bank accounts")).toBeNull();
    expect(screen.queryByText("See what you can do")).toBeNull();
    expect(screen.queryByText("Temporary chat")).toBeNull();
    expect(mockListMailboxes).not.toHaveBeenCalled();
    expect(mockFetchAllGoals).not.toHaveBeenCalled();
    expect(mockFetchFinanceAccounts).not.toHaveBeenCalled();
  });

  it("waits to render the greeting until the viewer name profile probe settles", async () => {
    mockAuthState.viewerName = null;
    mockAuthState.viewerProfileReady = false;

    const rendered = await render(
      <QueryClientProvider client={client}>
        <NewChatWelcome />
      </QueryClientProvider>,
    );

    expect(screen.queryByText(/Good (morning|afternoon|evening)/)).toBeNull();

    mockAuthState.viewerName = "Alex Tester";
    mockAuthState.viewerProfileReady = true;
    await rendered.rerender(
      <QueryClientProvider client={client}>
        <NewChatWelcome />
      </QueryClientProvider>,
    );

    expect(
      screen.getByText(/Good (morning|afternoon|evening), Alex/),
    ).toBeTruthy();
  });

  it("renders only job examples on explicit New Job entry", async () => {
    mockAuthState.signedIn = true;
    mockAuthState.isAnonymous = false;
    const onSendPrompt = jest.fn();

    await render(
      <QueryClientProvider client={client}>
        <JobExamplesWelcome onSendPrompt={onSendPrompt} />
      </QueryClientProvider>,
    );

    expect(screen.getByText("New job")).toBeTruthy();
    expect(screen.getByText("Tap an example to start")).toBeTruthy();
    expect(screen.queryByText(/Good (morning|afternoon|evening), Alex/)).toBeNull();
    expect(screen.queryByText("Get set up")).toBeNull();
    expect(screen.queryByText("See what you can do")).toBeNull();
    expect(screen.queryByText("Temporary chat")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Find a quiet mechanical keyboard" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Compare options" })).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: "Find a quiet mechanical keyboard" }),
    );
    expect(screen.getByRole("button", { name: "Compare options" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Compare options" }));
    expect(onSendPrompt).toHaveBeenCalledWith(JOB_EXAMPLE_PROMPTS[0]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("hides the greeting on Projects and switches to Goals and Workspace", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    fireEvent.press(screen.getByRole("button", { name: "Projects" }));
    await waitFor(() => {
      expect(screen.getByText("Projects body")).toBeTruthy();
    });
    expect(screen.queryByText(/Good (morning|afternoon|evening), Alex/)).toBeNull();

    fireEvent.press(screen.getByRole("button", { name: "Goals" }));
    await waitFor(() => {
      expect(screen.getByText("Active goals")).toBeTruthy();
    });

    fireEvent.press(screen.getByRole("button", { name: "Workspace" }));
    await waitFor(() => {
      expect(screen.getByText("Projects")).toBeTruthy();
    });
    expect(screen.queryByText("Automations")).toBeNull();
    expect(screen.queryByText("Scheduled Jobs")).toBeNull();
    expect(screen.getByText("Library")).toBeTruthy();
    // Unified Tasks and custom agents were removed from mobile Workspace.
    expect(screen.queryByText("Tasks")).toBeNull();
    expect(screen.queryByText("Agents")).toBeNull();
    expect(screen.queryByText("Active goals")).toBeNull();

    const projectButtons = screen.getAllByRole("button", { name: "Projects" });
    const workspaceProjects = projectButtons.find(
      (button) =>
        button.props.accessibilityHint === "Organize goals, tasks & chats",
    );
    expect(workspaceProjects).toBeTruthy();
    fireEvent.press(workspaceProjects!);
    expect(mockPush).toHaveBeenCalledWith("/more/projects");
  });
});

describe("home tab pill geometry", () => {
  it("computes sliding pill offsets for the centered four-slot track", () => {
    expect(homeOverviewIndexForKey("chat")).toBe(0);
    expect(homeOverviewIndexForKey("jobs")).toBe(1);
    expect(homeOverviewIndexForKey("goals")).toBe(2);
    expect(homeOverviewIndexForKey("more")).toBe(3);
    // 400pt row -> 40pt padding each side -> 320pt track -> 80pt slots (centers 80, 160, 240, 320).
    expect(tabPillOffset({ rowWidth: 400, index: 0, pillWidth: 48 })).toBe(56);
    expect(tabPillOffset({ rowWidth: 400, index: 1, pillWidth: 48 })).toBe(136);
    expect(tabPillOffset({ rowWidth: 400, index: 0 })).toBe(47);
    expect(tabPillOffset({ rowWidth: 0, index: 2 })).toBe(0);
  });
});
