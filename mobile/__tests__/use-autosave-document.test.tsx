import { AppState, type AppStateStatus } from "react-native";
import { act, renderHook } from "@testing-library/react-native";

import { useAutosaveDocument } from "@/components/editors/use-autosave-document";

describe("useAutosaveDocument", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("debounces edits and queues a follow-up flush when an edit arrives mid-save", async () => {
    let revision = 1;
    let savedRevision = 0;
    const resolvers: Array<() => void> = [];
    const onSave = jest.fn(() => {
      const target = revision;
      return new Promise<boolean>((resolve) => {
        resolvers.push(() => {
          savedRevision = target;
          resolve(true);
        });
      });
    });

    const { result } = await renderHook(() =>
      useAutosaveDocument({
        documentKey: "doc-1",
        debounceMs: 500,
        isDirty: () => revision !== savedRevision,
        onSave,
      }),
    );

    await act(async () => {
      result.current.scheduleSave();
    });
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(onSave).toHaveBeenCalledTimes(1);

    // Edit arrives while the first save is still in flight.
    revision = 2;
    await act(async () => {
      void result.current.flushNow();
    });
    expect(onSave).toHaveBeenCalledTimes(1);

    // Finish first save -> follow-up flush runs automatically via microtask.
    await act(async () => {
      resolvers.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSave).toHaveBeenCalledTimes(2);
    await act(async () => {
      resolvers.shift()?.();
      await Promise.resolve();
    });
    expect(savedRevision).toBe(2);
  });

  it("flushes pending debounced edits when the app moves to background", async () => {
    let appStateListener: ((status: AppStateStatus) => void) | null = null;
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, fn) => {
      appStateListener = fn as (status: AppStateStatus) => void;
      return { remove: jest.fn() } as never;
    });

    const onSave = jest.fn(async () => true);
    const { result } = await renderHook(() =>
      useAutosaveDocument({
        documentKey: "doc-1",
        debounceMs: 1000,
        isDirty: () => true,
        onSave,
      }),
    );

    await act(async () => {
      result.current.scheduleSave();
    });
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => {
      appStateListener?.("background");
      await Promise.resolve();
    });

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("invalidates in-flight saves on documentKey change and flushes dirty drafts on unmount", async () => {
    const isCurrentSnapshots: boolean[] = [];
    let resolveFirst: (() => void) | null = null;
    const onSave = jest.fn(
      ({ isCurrent }: { readonly isCurrent: () => boolean }) =>
        new Promise<boolean>((resolve) => {
          resolveFirst = () => {
            isCurrentSnapshots.push(isCurrent());
            resolve(true);
          };
        }),
    );
    const onUnmountSave = jest.fn();

    const { result, rerender, unmount } = await renderHook(
      ({ docKey }: { docKey: string }) =>
        useAutosaveDocument({
          documentKey: docKey,
          debounceMs: 500,
          isDirty: () => true,
          onSave,
          onUnmountSave,
        }),
      { initialProps: { docKey: "doc-1" } },
    );

    await act(async () => {
      void result.current.flushNow();
    });
    expect(onSave).toHaveBeenCalledTimes(1);

    // Switch to doc-2 while doc-1 save is still in flight -> no duplicate unmount write since savingRef is true.
    await rerender({ docKey: "doc-2" });
    expect(onUnmountSave).not.toHaveBeenCalled();

    await act(async () => {
      resolveFirst?.();
      await Promise.resolve();
    });
    expect(isCurrentSnapshots).toEqual([false]);

    // Now idle & dirty -> unmount triggers onUnmountSave once.
    await unmount();
    expect(onUnmountSave).toHaveBeenCalledTimes(1);
  });
});
