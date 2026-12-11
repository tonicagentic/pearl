jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (Component: unknown) => Component,
}));

jest.mock("expo-router/react-navigation", () => ({
  useHeaderHeight: () => 96,
}));

jest.mock("react-native-svg", () => {
  const ReactLocal = require("react");
  const { View } = require("react-native");
  const Stub = (props: { children?: unknown }) =>
    ReactLocal.createElement(View, null, props.children);
  return {
    __esModule: true,
    default: Stub,
    Defs: Stub,
    Mask: Stub,
    Rect: Stub,
  };
});

jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (C: unknown) => C,
    },
    Easing: { out: (e: unknown) => e, cubic: {} },
    interpolate: () => 0,
    runOnJS: (fn: (...args: unknown[]) => unknown) => fn,
    useAnimatedStyle: () => ({}),
    useSharedValue: (v: unknown) => ({ value: v }),
    withTiming: (v: unknown) => v,
  };
});

jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    __store: store,
  };
});

import {
  advanceHomeWalkthrough,
  armHomeWalkthrough,
  finishHomeWalkthrough,
  getHomeWalkthroughStateForTests,
  resetHomeWalkthroughRuntimeForTests,
  startHomeWalkthrough,
} from "@/components/home/home-walkthrough";
import {
  homeWalkthroughFlags,
  loadHomeWalkthroughCompleted,
  peekHomeWalkthroughCompleted,
  resetHomeWalkthroughCompletedForTests,
  saveHomeWalkthroughCompleted,
} from "@/src/home-walkthrough";

function clearStore() {
  (
    jest.requireMock("expo-secure-store") as { __store: Map<string, string> }
  ).__store.clear();
}

describe("home walkthrough", () => {
  const previousForce = homeWalkthroughFlags.force;

  beforeEach(() => {
    homeWalkthroughFlags.force = false;
    resetHomeWalkthroughCompletedForTests();
    resetHomeWalkthroughRuntimeForTests();
    clearStore();
  });

  afterAll(() => {
    homeWalkthroughFlags.force = previousForce;
  });

  it("runs composer → carousel → done and persists", async () => {
    await armHomeWalkthrough();
    expect(getHomeWalkthroughStateForTests().pending).toBe(true);

    startHomeWalkthrough();
    expect(getHomeWalkthroughStateForTests().step).toBe("composer");
    expect(getHomeWalkthroughStateForTests().hideOverview).toBe(true);

    advanceHomeWalkthrough();
    expect(getHomeWalkthroughStateForTests().step).toBe("carousel");

    await finishHomeWalkthrough();
    expect(getHomeWalkthroughStateForTests().step).toBeNull();
    expect(getHomeWalkthroughStateForTests().hideOverview).toBe(false);
    expect(await loadHomeWalkthroughCompleted()).toBe(true);
  });

  it("does not arm after completed", async () => {
    await saveHomeWalkthroughCompleted();
    await armHomeWalkthrough();
    expect(getHomeWalkthroughStateForTests().pending).toBe(false);
    expect(peekHomeWalkthroughCompleted()).toBe(true);
  });

  it("skips SecureStore write while FORCE is on", async () => {
    homeWalkthroughFlags.force = true;
    resetHomeWalkthroughCompletedForTests();
    clearStore();
    await armHomeWalkthrough();
    startHomeWalkthrough();
    await finishHomeWalkthrough();
    expect(peekHomeWalkthroughCompleted()).toBe(false);
    expect(await loadHomeWalkthroughCompleted()).toBe(false);
  });
});
