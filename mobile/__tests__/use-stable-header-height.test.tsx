import { renderHook } from "@testing-library/react-native";

let mockHeaderHeight = 0;
let mockTopInset = 59;

jest.mock("expo-router/react-navigation", () => ({
  useHeaderHeight: () => mockHeaderHeight,
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: mockTopInset, bottom: 34, left: 0, right: 0 }),
}));

import {
  __resetStableHeaderHeightForTests,
  useStableHeaderHeight,
} from "@/src/use-stable-header-height";

describe("useStableHeaderHeight", () => {
  beforeEach(() => {
    __resetStableHeaderHeightForTests();
    mockHeaderHeight = 0;
    mockTopInset = 59;
  });

  it("falls back to safe-area top + 44 before UIKit reports a header height", async () => {
    const { result } = await renderHook(() => useStableHeaderHeight());
    expect(result.current).toBe(103);
  });

  it("caches the last non-zero header height across later zero-frame mounts", async () => {
    mockHeaderHeight = 112;
    const first = await renderHook(() => useStableHeaderHeight());
    expect(first.result.current).toBe(112);
    await first.unmount();

    mockHeaderHeight = 0;
    const second = await renderHook(() => useStableHeaderHeight());
    expect(second.result.current).toBe(112);
    await second.unmount();
  });

  it("does not reuse an expanded search header for a standard sibling tab", async () => {
    mockHeaderHeight = 180;
    const searchHeader = await renderHook(() => useStableHeaderHeight());
    expect(searchHeader.result.current).toBe(180);
    await searchHeader.unmount();

    mockHeaderHeight = 0;
    const standardHeader = await renderHook(() => useStableHeaderHeight());
    expect(standardHeader.result.current).toBe(103);
    await standardHeader.unmount();
  });
});
