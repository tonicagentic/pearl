import { fireEvent, render, screen } from "@testing-library/react-native";

import { OfflineBanner, useHasOfflineBanner } from "@/components/ui/offline-banner";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";

jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({ RefreshIcon: () => null }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/offline-mutation-queue", () => ({ useOfflineSyncStatus: jest.fn() }));

const idle = {
  pendingCount: 0,
  failures: [],
  resolve: jest.fn(),
  syncing: false,
  lastSyncError: null,
  progress: null,
  setProgress: jest.fn(),
  enqueueMutation: jest.fn(),
  flushNow: jest.fn().mockResolvedValue(undefined),
  clearSyncError: jest.fn(),
};

function ChatStatus() {
  const visible = useHasOfflineBanner();
  return visible ? <OfflineBanner /> : null;
}

test("background sync has distinct progress and delayed states and clears when complete", async () => {
  const sync = jest.mocked(useOfflineSyncStatus);
  sync.mockReturnValue({ ...idle, progress: { kind: "downloading", done: 2, total: 5 } });
  const view = await render(<ChatStatus />);
  expect(screen.getByLabelText("Saving for offline use. 2 of 5")).toBeTruthy();

  sync.mockReturnValue({ ...idle, progress: { kind: "delayed" } });
  await view.rerender(<ChatStatus />);
  expect(screen.getByLabelText("Sync delayed. Pearl will retry automatically.")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();

  sync.mockReturnValue(idle);
  await view.rerender(<ChatStatus />);
  expect(view.toJSON()).toBeNull();
});

test("an edit sync error still takes priority and can be retried", async () => {
  jest.mocked(useOfflineSyncStatus).mockReturnValue({
    ...idle,
    progress: { kind: "delayed" },
    lastSyncError: "Couldn’t sync your edit.",
  });
  await render(<OfflineBanner compact />);
  expect(screen.queryByText("Sync delayed")).toBeNull();
  await fireEvent.press(screen.getByRole("button"));
  expect(idle.flushNow).toHaveBeenCalledTimes(1);
});
