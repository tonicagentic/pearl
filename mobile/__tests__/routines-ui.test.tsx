import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { RoutineEditor } from "@/components/routines/routine-editor";
import { TaskChecklist } from "@/components/tasks/task-checklist";
import { saveRoutines } from "@/src/offline/routines";
import { fetchChecklist, fetchRoutines } from "@/src/routines-client";

jest.mock("expo-haptics", () => ({
  selectionAsync: jest.fn(),
}));
jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (component: unknown) => component,
}));
jest.mock("@/src/network-status", () => ({
  useNetworkStatus: () => ({ offline: false }),
}));
jest.mock("@/src/offline/routines", () => ({
  saveRoutines: jest.fn(),
}));
jest.mock("@/src/routines-client", () => ({
  fetchChecklist: jest.fn(),
  fetchRoutines: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

test("routine editor blocks an invalid day on the first save attempt", async () => {
  const run = jest.fn();
  await render(
    <RoutineEditor
      areaId="area-1"
      busy={false}
      pending={null}
      run={run}
      onDone={jest.fn()}
    />,
  );

  await fireEvent.changeText(screen.getByLabelText("Routine name"), "Pay rent");
  await fireEvent.changeText(screen.getByLabelText("Day of month"), "31");
  await fireEvent.press(screen.getByText("Save routine"));

  expect(run).not.toHaveBeenCalled();
  expect(screen.getAllByText("Use a day from 1 to 28.").length).toBeGreaterThan(0);
});

test("failed checklist toggles restore the previous checked state", async () => {
  jest.mocked(fetchChecklist).mockResolvedValue([
    {
      id: "item-1",
      title: "Pack charger",
      notes: null,
      sortIndex: 0,
      checkedAt: null,
      sourceItemId: null,
    },
  ]);
  jest.mocked(fetchRoutines).mockResolvedValue({ areas: [], templates: [] });
  jest.mocked(saveRoutines).mockRejectedValue(new Error("Could not sync."));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await render(
    <QueryClientProvider client={client}>
      <TaskChecklist issueId="task-1" />
    </QueryClientProvider>,
  );

  const checkbox = await screen.findByRole("checkbox");
  await fireEvent.press(checkbox);

  await waitFor(() => {
    expect(screen.getByRole("checkbox").props.accessibilityState).toEqual({
      checked: false,
    });
  });
  expect(screen.getByText("Could not sync.")).toBeTruthy();
  client.clear();
});
