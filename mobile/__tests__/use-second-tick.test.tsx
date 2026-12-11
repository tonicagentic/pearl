import { act, renderHook } from "@testing-library/react-native";

import { useSecondTick } from "@/src/use-second-tick";

describe("useSecondTick", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("shares one 1s interval across multiple active subscribers and stops when idle", async () => {
    const setIntervalSpy = jest.spyOn(global, "setInterval");
    const clearIntervalSpy = jest.spyOn(global, "clearInterval");

    const first = await renderHook(
      ({ enabled }: { enabled: boolean }) => useSecondTick(enabled),
      { initialProps: { enabled: true } },
    );
    const second = await renderHook(
      ({ enabled }: { enabled: boolean }) => useSecondTick(enabled),
      { initialProps: { enabled: true } },
    );

    expect(setIntervalSpy).toHaveBeenCalledTimes(1);

    const before = first.result.current;
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(first.result.current).toBeGreaterThan(before);
    expect(second.result.current).toBe(first.result.current);

    await first.rerender({ enabled: false });
    expect(clearIntervalSpy).not.toHaveBeenCalled();

    await second.unmount();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    await first.unmount();
  });
});
