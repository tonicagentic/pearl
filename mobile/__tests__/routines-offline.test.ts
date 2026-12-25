import { QueryClient } from "@tanstack/react-query";

import { executeAction, queuedActions } from "@/src/offline/actions";
import { saveRoutines } from "@/src/offline/routines";
import { postRoutines } from "@/src/routines-client";

const mockRecords = new Map<string, unknown>();
jest.mock("@/src/offline/store", () => ({
  hasStore: () => true,
  getLocal: (key: string) => mockRecords.get(key),
  putLocal: (key: string, value: unknown) => mockRecords.set(key, value),
  transaction: (run: () => unknown) => run(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "queue-id" }));
jest.mock("@/src/routines-client", () => ({ postRoutines: jest.fn() }));

beforeEach(() => {
  mockRecords.clear();
  jest.clearAllMocks();
});

test("new offline routine writes use the canonical action and entity", async () => {
  await saveRoutines(new QueryClient(), { op: "mark-done", id: "routine-1" }, true);
  expect(queuedActions()[0]?.op).toEqual(expect.objectContaining({
    kind: "registered",
    action: "routines:write",
    entity: "routines",
  }));
});

test("legacy responsibility writes replay through the routines endpoint", async () => {
  jest.mocked(postRoutines).mockResolvedValue({});
  const client = new QueryClient();
  const invalidate = jest.spyOn(client, "invalidateQueries");
  await executeAction({
    kind: "registered",
    action: "responsibilities:write",
    entity: "responsibilities",
    payload: { op: "mark-done", id: "old-routine" },
  }, "old-queue-id", client);
  expect(postRoutines).toHaveBeenCalledWith({ op: "mark-done", id: "old-routine" });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["routines"] });
});
