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
}));

jest.mock("@/src/auth", () => ({
  useAuth: () => ({ viewerName: "Alex Tester" }),
}));

jest.mock("@/src/network-status", () => ({
  useNetworkStatus: () => ({ offline: false }),
}));

jest.mock("@/src/navigation-theme", () => ({
  usePearlForeground: () => "#111111",
}));

jest.mock("@/components/home/today-hub-body", () => {
  const { Text, View } = require("react-native");
  return {
    TodayHubBody: () => (
      <View>
        <Text>Good afternoon, Alex</Text>
        <Text>Today agenda</Text>
      </View>
    ),
  };
});

jest.mock("@/components/goals/goals-hub-body", () => {
  const { Text } = require("react-native");
  return {
    GoalsHubBody: () => <Text>Active goals</Text>,
  };
});

jest.mock("@/components/tasks/tasks-hub-body", () => {
  const { Text } = require("react-native");
  return {
    TasksHubBody: () => <Text>Task lists</Text>,
  };
});

jest.mock("@/components/automations/automations-hub-body", () => {
  const { Text } = require("react-native");
  return {
    AutomationsHubBody: () => <Text>Automation list</Text>,
  };
});

jest.mock("@/components/library/library-hub-body", () => {
  const { Text } = require("react-native");
  return {
    LibraryHubBody: () => <Text>Library items</Text>,
  };
});

jest.mock("@/components/finances/finances-hub-body", () => {
  const { Text } = require("react-native");
  return {
    FinancesHubBody: () => <Text>Finances panels</Text>,
  };
});

jest.mock("@/components/projects/projects-hub-body", () => {
  const ReactLocal = require("react");
  const { Pressable, Text, View } = require("react-native");
  const { router } = require("expo-router");
  return {
    ProjectsHubBody: ({
      projectHref,
    }: {
      projectHref?: (projectId: string) => string;
    }) =>
      ReactLocal.createElement(
        View,
        null,
        ReactLocal.createElement(Text, null, "2 projects."),
        ReactLocal.createElement(
          Pressable,
          {
            accessibilityLabel: "Personal",
            onPress: () =>
              router.push(projectHref ? projectHref("p1") : "/project/p1"),
          },
          ReactLocal.createElement(Text, null, "Personal"),
        ),
        ReactLocal.createElement(Text, null, "test"),
      ),
  };
});

// Single-label title strip + active-only body so tests can switch pages without
// fighting the infinite buffer clones.
jest.mock("@/components/home/home-overview-title-carousel", () => {
  const ReactLocal = require("react");
  const { Pressable, Text, View } = require("react-native");
  const {
    useHomeOverview,
  } = require("@/components/home/home-overview-context");
  return {
    HomeOverviewTitleCarousel: () => {
      const { pages, index, setIndex } = useHomeOverview();
      return ReactLocal.createElement(
        View,
        { testID: "home-overview-title-carousel" },
        pages.map(
          (
            page: { key: string; label: string },
            pageIndex: number,
          ) =>
            ReactLocal.createElement(
              Pressable,
              {
                key: page.key,
                accessibilityRole: "button",
                accessibilityLabel: page.label,
                accessibilityState: { selected: pageIndex === index },
                onPress: () => setIndex(pageIndex, "tap"),
              },
              ReactLocal.createElement(Text, null, page.label),
            ),
        ),
      );
    },
  };
});

jest.mock("@/components/home/home-overview-pager", () => {
  const ReactLocal = require("react");
  const { View } = require("react-native");
  const {
    useHomeOverview,
  } = require("@/components/home/home-overview-context");
  const { TodayHubBody } = require("@/components/home/today-hub-body");
  const { ProjectsHubBody } = require("@/components/projects/projects-hub-body");
  const { GoalsHubBody } = require("@/components/goals/goals-hub-body");
  const { TasksHubBody } = require("@/components/tasks/tasks-hub-body");
  const {
    AutomationsHubBody,
  } = require("@/components/automations/automations-hub-body");
  const { LibraryHubBody } = require("@/components/library/library-hub-body");
  const { FinancesHubBody } = require("@/components/finances/finances-hub-body");
  const { overviewProjectHref } = require("@/src/overview-ui");
  return {
    HomeOverviewPager: () => {
      const { page } = useHomeOverview();
      return ReactLocal.createElement(
        View,
        { testID: "home-overview-pager" },
        page === "today"
          ? ReactLocal.createElement(TodayHubBody, null)
          : null,
        page === "projects"
          ? ReactLocal.createElement(ProjectsHubBody, {
              projectHref: overviewProjectHref,
            })
          : null,
        page === "goals"
          ? ReactLocal.createElement(GoalsHubBody, null)
          : null,
        page === "tasks"
          ? ReactLocal.createElement(TasksHubBody, null)
          : null,
        page === "automations"
          ? ReactLocal.createElement(AutomationsHubBody, null)
          : null,
        page === "library"
          ? ReactLocal.createElement(LibraryHubBody, null)
          : null,
        page === "finances"
          ? ReactLocal.createElement(FinancesHubBody, null)
          : null,
      );
    },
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

  it("renders Today by default with greeting and all carousel titles", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Good (morning|afternoon|evening), Alex/)).toBeTruthy();

    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Projects")).toBeTruthy();
    expect(screen.getByText("Goals")).toBeTruthy();
    expect(screen.getByText("Tasks")).toBeTruthy();
    expect(screen.getByText("Automations")).toBeTruthy();
    // Library lives in the drawer, not the home carousel.
    expect(screen.queryByText("Library")).toBeNull();
    // Finances is gated off for App Store (FINANCES_ENABLED=false).
    expect(screen.queryByText("Finances")).toBeNull();
    expect(screen.getByText("Today agenda")).toBeTruthy();
    expect(screen.queryByText("Notes")).toBeNull();
    expect(screen.queryByText("2 projects.")).toBeNull();
    expect(screen.queryByText("Active goals")).toBeNull();
    expect(screen.queryByText("Task lists")).toBeNull();
  });

  it("hides greeting on Projects and switches Goals and Tasks", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Today agenda")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Projects" }));
    await waitFor(() => {
      expect(screen.getByText("2 projects.")).toBeTruthy();
    });
    expect(screen.queryByText(/Good (morning|afternoon|evening), Alex/)).toBeNull();
    expect(screen.queryByText("Today agenda")).toBeNull();
    expect(screen.getByText("Personal")).toBeTruthy();
    expect(screen.getByText("test")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Goals" }));
    await waitFor(() => {
      expect(screen.getByText("Active goals")).toBeTruthy();
    });

    fireEvent.press(screen.getByRole("button", { name: "Tasks" }));
    await waitFor(() => {
      expect(screen.getByText("Task lists")).toBeTruthy();
    });
  });

  it("opens a project on the home stack from Overview", async () => {
    await render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    fireEvent.press(screen.getByRole("button", { name: "Projects" }));
    await waitFor(() => {
      expect(screen.getByText("Personal")).toBeTruthy();
    });

    fireEvent.press(screen.getByLabelText(/Personal/));
    expect(mockPush).toHaveBeenCalledWith("/project/p1");
  });
});
