import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { MemoryScreen } from "@/components/settings/memory-screen";
import { memories } from "@/src/offline/settings";

jest.mock("@/src/offline/settings", () => ({
  memories: { write: jest.fn(), pending: () => false, read: jest.fn() },
}));
jest.mock("@/src/query-client", () => ({
  queryKeys: { memories: ["memories"] },
  DOMAIN_LIST_STALE_MS: Infinity,
}));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/offline-mutation-queue", () => ({ useOfflineSyncStatus: () => ({ failures: [] }) }));
jest.mock("@/components/settings/sheet-scaffold", () => ({
  SheetScaffold: jest.requireActual("react-native").View,
}));
jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (component: unknown) => component,
}));
jest.mock("@/components/ui/icons", () => ({
  Trash2Icon: () => null,
  PencilIcon: () => null,
  NotebookPenIcon: () => null,
}));

const snapshot = {
  entries: [
    { index: 80, text: "Short replies", revision: 2, pinned: true },
    { index: 101, text: "Tea first", revision: 4 },
  ],
  historyEnabled: false,
  recallCharacters: 255,
  recallLimit: 4000,
};

async function openMemory() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  client.setQueryData(["memories"], snapshot);
  jest.mocked(memories.write).mockClear().mockResolvedValue(snapshot);
  await render(
    <QueryClientProvider client={client}>
      <MemoryScreen />
    </QueryClientProvider>,
  );
  return client;
}

test("pinning uses stable indexes, independently of past chat recall", async () => {
  const client = await openMemory();
  expect(screen.getByText("Pinned · 1")).toBeTruthy();
  expect(screen.getByText("Searchable · 1")).toBeTruthy();
  expect(screen.getByLabelText("Recall past chats").props.value).toBe(false);
  await fireEvent.press(screen.getByLabelText("Pin memory"));
  expect(memories.write).toHaveBeenCalledWith(client, {
    op: { type: "pin", index: 101, pinned: true, expectedRevision: 4 },
    previousText: "Tea first", previousPinned: false,
  });
  await fireEvent.press(screen.getByLabelText("Unpin memory"));
  expect(memories.write).toHaveBeenCalledWith(client, expect.objectContaining({
    op: { type: "pin", index: 80, pinned: false, expectedRevision: 2 },
  }));
  await fireEvent(screen.getByLabelText("Recall past chats"), "valueChange", true);
  expect(memories.write).toHaveBeenLastCalledWith(client, { op: { type: "history", enabled: true } });
});

test("a refresh while typing does not silently rebase the editor", async () => {
  const client = await openMemory();
  await fireEvent.press(screen.getAllByLabelText("Edit memory")[0]);
  await fireEvent.changeText(screen.getByDisplayValue("Short replies"), "Brief replies");
  client.setQueryData(["memories"], {
    ...snapshot,
    entries: [{ ...snapshot.entries[0], revision: 3, text: "Changed elsewhere" }],
  });
  await waitFor(() => expect(screen.queryByText("Tea first")).toBeNull());
  await fireEvent.press(screen.getByLabelText("Save"));
  expect(memories.write).toHaveBeenCalledWith(client, {
    op: { type: "update", index: 80, text: "Brief replies", expectedRevision: 2 },
    previousText: "Short replies", previousPinned: true,
  });
});
