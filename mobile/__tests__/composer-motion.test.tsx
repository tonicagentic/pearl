import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";

import { ComposerTrailingControls } from "@/components/assistant-ui/elements/composer-trailing-controls";
import { COMPOSER_CHIP } from "@/components/assistant-ui/elements/composer-morph";

const mockSend = jest.fn();
const mockCancel = jest.fn();
const mockState = {
  composer: { canSend: true, isEmpty: false, attachments: [] },
  thread: { isRunning: false, capabilities: { queue: false, cancel: true } },
};

jest.mock("@assistant-ui/react-native", () => ({
  useAui: () => ({ composer: { send: mockSend, cancel: mockCancel } }),
  useAuiState: (pick: (state: typeof mockState) => unknown) => pick(mockState),
}));
jest.mock("react-native-gesture-handler", () => ({
  Pressable: jest.requireActual("react-native").Pressable,
}));
jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(async () => {}),
}));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  mockState.thread.isRunning = false;
});

it("keeps one iOS target from Send to Stop and leaves send feedback to the pipeline", async () => {
  const controls = () => <ComposerTrailingControls preparingAttachment={false} />;
  const { rerender } = await render(controls());
  const send = screen.getByRole("button", { name: "Send message" });
  expect(send).toHaveStyle({ width: COMPOSER_CHIP, height: COMPOSER_CHIP });
  await fireEvent.press(send);
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(Haptics.impactAsync).not.toHaveBeenCalled();

  mockState.thread.isRunning = true;
  await rerender(controls());
  const stop = screen.getByRole("button", { name: "Stop generating" });
  expect(stop).toBe(send);
  expect(stop).toHaveStyle({ width: COMPOSER_CHIP, height: COMPOSER_CHIP });
  expect(Haptics.impactAsync).not.toHaveBeenCalled();
  await fireEvent.press(stop);
  expect(mockCancel).toHaveBeenCalledTimes(1);
  expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
});

it("does not submit a draft if generation ends during a Stop press", async () => {
  mockState.thread.isRunning = true;
  const { rerender } = await render(<ComposerTrailingControls preparingAttachment={false} />);
  const stop = screen.getByRole("button", { name: "Stop generating" });
  await fireEvent(stop, "pressIn");
  mockState.thread.isRunning = false;
  await rerender(<ComposerTrailingControls preparingAttachment={false} />);
  await fireEvent.press(screen.getByRole("button", { name: "Send message" }));
  expect(mockSend).not.toHaveBeenCalled();
  expect(mockCancel).not.toHaveBeenCalled();
  expect(Haptics.impactAsync).not.toHaveBeenCalled();
});

it("gives no feedback for a disabled send and one tick for a text-only answer", async () => {
  const { rerender } = await render(<ComposerTrailingControls preparingAttachment />);
  await fireEvent.press(screen.getByRole("button", { name: "Send message" }));
  expect(mockSend).not.toHaveBeenCalled();
  expect(Haptics.impactAsync).not.toHaveBeenCalled();
  mockState.thread.isRunning = true;
  await rerender(<ComposerTrailingControls preparingAttachment={false} textReplyPending />);
  await fireEvent.press(screen.getByRole("button", { name: "Send message" }));
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
});
