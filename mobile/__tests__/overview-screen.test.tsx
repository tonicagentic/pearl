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
  // Skip focus refetch loops so Jest can exit cleanly.
  useFocusEffect: () => {},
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

jest.mock("@/components/tasks/tasks-hub-body", () => {
  const { Text } = require("react-native");
  return {
    TasksHubBody: () => <Text>Inbox</Text>,
  };
});

jest.mock("@/components/goals/goals-hub-body", () => {
  const { Text } = require("react-native");
  return {
    GoalsHubBody: () => <Text>Tracking</Text>,
  };
});

jest.mock("@/components/notes/notes-hub-body", () => {
  const { Text } = require("react-native");
  return {
    NotesHubBody: () => <Text>No notes yet.</Text>,
  };
});

jest.mock("@/components/project-mark", () => {
  const { View } = require("react-native");
  return {
    ProjectMark: () => <View testID="project-mark" />,
  };
});

jest.mock("@/components/workspaces/project-label-chip", () => {
  const { Text: LabelText } = require("react-native");
  return {
    ProjectLabelChip: ({ label }: { label: { name: string } }) => (
      <LabelText>{label.name}</LabelText>
    ),
  };
});

jest.mock("@/src/projects-client", () => ({
  fetchProjects: jest.fn(async () => [
    {
      id: "p1",
      name: "Personal",
      instructions: "",
      status: "backlog",
      priority: "none",
      startDate: null,
      targetDate: null,
      labels: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z",
    },
    {
      id: "p2",
      name: "test",
      instructions: "",
      status: "backlog",
      priority: "none",
      startDate: null,
      targetDate: null,
      labels: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-15T00:00:00.000Z",
    },
  ]),
}));

jest.mock("@/src/query-client", () => ({
  queryKeys: {
    projects: ["projects"],
  },
  queryErrorMessage: (error: unknown, fallback: string) =>
    error instanceof Error ? error.message : fallback,
  showQueryErrorBanner: () => false,
}));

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
    client = createClient();
  });

  afterEach(() => {
    client.clear();
    screen.unmount();
  });

  it("renders greeting, Tasks hub by default, and no Automations", async () => {
    render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Good (morning|afternoon|evening), Alex/)).toBeTruthy();
    });

    expect(screen.getByText("Tasks")).toBeTruthy();
    expect(screen.getByText("Projects")).toBeTruthy();
    expect(screen.getByText("Goals")).toBeTruthy();
    expect(screen.getByText("Notes")).toBeTruthy();
    expect(screen.getByText("Inbox")).toBeTruthy();
    expect(screen.queryByText("Tracking")).toBeNull();
    expect(screen.queryByText("2 projects.")).toBeNull();
    expect(screen.queryByText("No notes yet.")).toBeNull();
    expect(screen.queryByText("Automations")).toBeNull();
  });

  it("switches Goals, Projects, and Notes tabs", async () => {
    render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Inbox")).toBeTruthy();
    });

    fireEvent.press(screen.getByRole("button", { name: "Goals" }));
    await waitFor(() => {
      expect(screen.getByText("Tracking")).toBeTruthy();
    });

    fireEvent.press(screen.getByRole("button", { name: "Projects" }));
    await waitFor(() => {
      expect(screen.getByText("2 projects.")).toBeTruthy();
    });
    expect(screen.getByText("Personal")).toBeTruthy();
    expect(screen.getByText("test")).toBeTruthy();

    fireEvent.press(screen.getByRole("button", { name: "Notes" }));
    await waitFor(() => {
      expect(screen.getByText("No notes yet.")).toBeTruthy();
    });
  });

  it("opens a project on the home stack from Overview", async () => {
    render(
      <QueryClientProvider client={client}>
        <TrackScreen />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Projects" })).toBeTruthy();
    });

    fireEvent.press(screen.getByRole("button", { name: "Projects" }));
    await waitFor(() => {
      expect(screen.getByText("Personal")).toBeTruthy();
    });

    fireEvent.press(screen.getByLabelText(/Personal/));
    expect(mockPush).toHaveBeenCalledWith("/project/p1");
  });
});
