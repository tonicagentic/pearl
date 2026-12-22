import {
  BOOT_ENTRANCE_WINDOW_MS,
  isBootEntranceActive,
  markActivationHandoff,
  markBootStarted,
  resetBootEntranceForTests,
} from "@/components/shell/boot-entrance";

describe("boot entrance window", () => {
  afterEach(() => {
    resetBootEntranceForTests();
  });

  test("inactive before boot is marked", () => {
    expect(isBootEntranceActive(1_000)).toBe(false);
  });

  test("active at boot start and through the window, then closed", () => {
    markBootStarted(10_000);
    expect(isBootEntranceActive(10_000)).toBe(true);
    expect(isBootEntranceActive(10_000 + BOOT_ENTRANCE_WINDOW_MS)).toBe(true);
    expect(isBootEntranceActive(10_000 + BOOT_ENTRANCE_WINDOW_MS + 1)).toBe(
      false,
    );
  });

  test("marking is idempotent so a remount cannot re-arm the sequence", () => {
    markBootStarted(10_000);
    markBootStarted(50_000);
    // Window is still measured from the first (cold-launch) mark.
    expect(isBootEntranceActive(50_000)).toBe(false);
    expect(isBootEntranceActive(10_500)).toBe(true);
  });

  test("activation handoff intentionally re-arms the coordinated home entrance", () => {
    markBootStarted(10_000);
    markActivationHandoff(50_000);
    expect(isBootEntranceActive(50_000)).toBe(true);
    expect(isBootEntranceActive(10_500)).toBe(false);
  });

  test("reset clears the latch for the next cold launch", () => {
    markBootStarted(10_000);
    resetBootEntranceForTests();
    expect(isBootEntranceActive(10_000)).toBe(false);
    markBootStarted(20_000);
    expect(isBootEntranceActive(20_000)).toBe(true);
  });
});
