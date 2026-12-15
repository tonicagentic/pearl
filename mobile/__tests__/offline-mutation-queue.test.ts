import {
  createTempId,
  enqueueCoalescedMutation,
  isRetryableMutationError,
  isTempId,
  rewriteQueuedTempId,
  type QueuedOfflineMutation,
} from "@/src/offline-mutation-queue";
import { HttpError } from "@/src/http";

describe("offline-mutation-queue", () => {
  it("generates and identifies temporary client IDs", () => {
    const id = createTempId();
    expect(isTempId(id)).toBe(true);
    expect(isTempId("server-123")).toBe(false);
  });

  it("retains the first reviewed Profile values across offline edits", () => {
    const queued = enqueueCoalescedMutation([], {
      kind: "profile:update",
      payload: { displayName: "Riley" },
      expected: { displayName: null },
    });
    const merged = enqueueCoalescedMutation(queued, {
      kind: "profile:update",
      payload: { displayName: "Sam", birthdate: null },
      expected: { displayName: "Riley", birthdate: "2000-02-29" },
    });
    expect(merged).toHaveLength(1);
    expect(merged[0]!.op).toEqual({
      kind: "profile:update",
      payload: { displayName: "Sam", birthdate: null },
      expected: { displayName: null, birthdate: "2000-02-29" },
    });
    expect(isRetryableMutationError(new HttpError("Conflict", 409, null))).toBe(false);
  });

  it("coalesces consecutive updates for the same entity", () => {
    let queue: readonly QueuedOfflineMutation[] = [];
    queue = enqueueCoalescedMutation(queue, {
      kind: "task:update",
      id: "t1",
      payload: { title: "First" },
    });
    queue = enqueueCoalescedMutation(queue, {
      kind: "task:update",
      id: "t1",
      payload: { description: "Details", dueDate: "2026-12-15" },
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]!.op).toEqual({
      kind: "task:update",
      id: "t1",
      payload: {
        title: "First",
        description: "Details",
        dueDate: "2026-12-15",
      },
    });
  });

  it("merges create + update on a tempId and cancels create + delete locally", () => {
    const tempId = createTempId();
    let queue: readonly QueuedOfflineMutation[] = [];
    queue = enqueueCoalescedMutation(queue, {
      kind: "task:create",
      tempId,
      payload: { title: "Buy milk" },
    });
    queue = enqueueCoalescedMutation(queue, {
      kind: "task:update",
      id: tempId,
      payload: { title: "Buy oat milk", dueDate: "2026-12-20" },
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]!.op).toEqual({
      kind: "task:create",
      tempId,
      payload: { title: "Buy oat milk", dueDate: "2026-12-20" },
    });

    // Deleting the offline-created item removes both without sending anything.
    queue = enqueueCoalescedMutation(queue, {
      kind: "task:delete",
      id: tempId,
    });
    expect(queue).toHaveLength(0);
  });

  it("coalesces repeated resolve / toggle booleans and rewrites tempIds across dependents", () => {
    const tempProjectId = createTempId();
    let queue: readonly QueuedOfflineMutation[] = [];
    queue = enqueueCoalescedMutation(queue, {
      kind: "task:resolve",
      id: "t1",
      resolved: true,
    });
    queue = enqueueCoalescedMutation(queue, {
      kind: "task:resolve",
      id: "t1",
      resolved: false,
    });
    queue = enqueueCoalescedMutation(queue, {
      kind: "goal:create",
      tempId: createTempId(),
      payload: { title: "Ship v2", projectId: tempProjectId },
    });
    queue = enqueueCoalescedMutation(queue, {
      kind: "project:update",
      id: tempProjectId,
      payload: { name: "Renamed" },
    });

    expect(queue).toHaveLength(3);
    expect(queue[0]!.op).toEqual({
      kind: "task:resolve",
      id: "t1",
      resolved: false,
    });

    const rewritten = rewriteQueuedTempId(
      queue,
      "project",
      tempProjectId,
      "proj-server-9",
    );
    expect(rewritten[1]!.op).toMatchObject({
      kind: "goal:create",
      payload: { title: "Ship v2", projectId: "proj-server-9" },
    });
    expect(rewritten[2]!.op).toEqual({
      kind: "project:update",
      id: "proj-server-9",
      payload: { name: "Renamed" },
    });
  });

  it("unfiles children when their unsynced parent is deleted", () => {
    const tempId = "temp:parent";
    let rows = enqueueCoalescedMutation([], {
      kind: "project:create",
      tempId,
      payload: { name: "Trips" },
    });
    rows = enqueueCoalescedMutation(rows, {
      kind: "task:create",
      tempId: "temp:task",
      payload: { projectId: tempId, title: "Book" },
    });
    rows = enqueueCoalescedMutation(rows, {
      kind: "note:update",
      id: "existing",
      payload: { projectId: tempId, markdown: "Keep this edit" },
    });
    expect(
      rewriteQueuedTempId(rows.slice(1), "project", tempId, "real")[0]?.op,
    ).toMatchObject({ payload: { projectId: "real" } });
    rows = enqueueCoalescedMutation(rows, {
      kind: "project:delete",
      id: tempId,
    });
    expect(rows.map((row) => row.op)).toEqual([
      {
        kind: "task:create",
        tempId: "temp:task",
        payload: { projectId: null, title: "Book" },
      },
      {
        kind: "note:update",
        id: "existing",
        payload: { projectId: null, markdown: "Keep this edit" },
      },
    ]);
  });

  it("doesn't fold PATCH-only fields or references to later parents into a create", () => {
    const tempId = "temp:goal";
    let rows = enqueueCoalescedMutation([], {
      kind: "goal:create",
      tempId,
      payload: { title: "Trip" },
    });
    rows = enqueueCoalescedMutation(rows, {
      kind: "goal:update",
      id: tempId,
      payload: { status: "done" },
    });
    rows = enqueueCoalescedMutation(rows, {
      kind: "project:create",
      tempId: "temp:p",
      payload: { name: "Trips" },
    });
    rows = enqueueCoalescedMutation(rows, {
      kind: "goal:update",
      id: tempId,
      payload: { projectId: "temp:p" },
    });
    expect(rows.map((row) => row.op.kind)).toEqual([
      "goal:create",
      "goal:update",
      "project:create",
      "goal:update",
    ]);
  });

  it("classifies transport/5xx errors as retryable and 4xx as permanent", () => {
    expect(
      isRetryableMutationError(new TypeError("Network request failed")),
    ).toBe(true);
    expect(
      isRetryableMutationError(new HttpError("Server down", 503, null)),
    ).toBe(true);
    expect(
      isRetryableMutationError(new HttpError("Rate limited", 429, null)),
    ).toBe(true);
    expect(
      isRetryableMutationError(new HttpError("Not found", 404, null)),
    ).toBe(false);
    expect(isRetryableMutationError(new HttpError("Conflict", 409, null))).toBe(
      false,
    );
  });
});
