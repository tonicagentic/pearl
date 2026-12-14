import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import * as Reanimated from "react-native-reanimated";

import { HomeTabBar } from "@/components/home/home-tab-bar";
import { useKeyboardHandler } from "@/src/keyboard-controller";
import { useTabKeyboardProgress } from "@/src/keyboard-motion";

let mockHeight = 0;
jest.mock("@/src/keyboard-controller", () => ({
  KeyboardController: {
    isVisible: () => mockHeight > 0,
    state: () => ({ height: mockHeight }),
  },
  useKeyboardHandler: jest.fn(),
}));
jest.mock("expo-router", () => ({ usePathname: () => "/" }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 34 }),
}));
jest.mock("@/components/home/home-walkthrough", () => ({
  WalkthroughHost: jest.requireActual("react-native").View,
}));
jest.mock("@/components/navigation/drawer-context", () => ({}));
jest.mock("@/components/shell/dismiss-keyboard", () => ({ dismissKeyboard: jest.fn() }));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/components/ui/jobs-loop-icon", () => ({}));
jest.mock("@/src/chat-context", () => ({}));
jest.mock("@/src/navigation-theme", () => ({ usePearlScreenBackground: () => "#000" }));

beforeEach(() => {
  mockHeight = 0;
  jest.clearAllMocks();
});
afterEach(() => {
  jest.restoreAllMocks();
});

const handlers = () => jest.mocked(useKeyboardHandler).mock.calls[0]![0];
const frame = (height: number) => ({ height, duration: 250 });

it.each([216, 408])("uses measured %i pt travel without jumping on start", async (height) => {
  const { result } = await renderHook(useTabKeyboardProgress);
  const keyboard = handlers();
  keyboard.onStart!(frame(height));
  expect(result.current.value).toBe(0);
  keyboard.onMove!(frame(height / 2));
  expect(result.current.value).toBe(0.5);
  keyboard.onEnd!(frame(height));
  expect(result.current.value).toBe(1);
  keyboard.onInteractive!(frame(height / 4));
  keyboard.onStart!(frame(0));
  expect(result.current.value).toBe(0.25);
  keyboard.onInteractive!(frame(height * 0.75));
  expect(result.current.value).toBe(0.75);
  keyboard.onEnd!(frame(0));
  expect(result.current.value).toBe(0);
});

it("keeps a visible keyboard covered through a resize, then uses its new span", async () => {
  mockHeight = 300;
  const { result } = await renderHook(useTabKeyboardProgress);
  const keyboard = handlers();
  keyboard.onStart!(frame(400));
  keyboard.onMove!(frame(350));
  expect(result.current.value).toBe(1);
  keyboard.onEnd!(frame(400));
  keyboard.onInteractive!(frame(200));
  expect(result.current.value).toBe(0.5);
});

it("removes covered tabs from touch and accessibility until fully closed", async () => {
  const reaction = jest.spyOn(Reanimated, "useAnimatedReaction");
  const select = jest.fn();
  await render(<HomeTabBar keyboardDriven onSelectTab={select} />);
  const [prepare, react] = reaction.mock.calls[0]!;
  const keyboard = handlers();
  keyboard.onStart!(frame(350));
  keyboard.onMove!(frame(10));
  await act(() => react(prepare(), false));
  const bar = () => screen.getByTestId("home-tab-bar", { includeHiddenElements: true });
  expect(bar().props.pointerEvents).toBe("none");
  expect(bar().props.accessibilityElementsHidden).toBe(true);
  expect(bar().props.importantForAccessibility).toBe("no-hide-descendants");
  keyboard.onEnd!(frame(0));
  await act(() => react(prepare(), true));
  expect(bar().props.pointerEvents).toBe("box-none");
  expect(bar().props.accessibilityElementsHidden).toBe(false);
  await fireEvent.press(screen.getByLabelText("New chat"));
  expect(Haptics.selectionAsync).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Jobs"));
  expect(select).toHaveBeenLastCalledWith("jobs");
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
});
