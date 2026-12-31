import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import { ComposerModelPicker } from "@/components/chat/model-picker";
import { setRemoteAgentSelection } from "@/src/remote-agent-selection";
import {
  DEFAULT_MODEL_KEY,
  getModelSelection,
  setModelSelection,
} from "@/src/model-selection";
import { router } from "expo-router";

const mockPresent = jest.fn();
const mockDismiss = jest.fn();
const mockSelect = jest.fn(async () => {});
let mockBillingTier: "free" | "paid" | null = null;
jest.mock("@/src/chat/context-hooks", () => ({
  useActiveChat: () => ({ activeWorkMode: "auto", setActiveWorkMode: mockSelect }),
}));
jest.mock("@/src/billing-client", () => ({
  getBillingTier: () => mockBillingTier,
  subscribeBillingTier: () => () => {},
}));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

jest.mock("@expo/ui/community/bottom-sheet", () => {
  const actualReact = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  const BottomSheetModal = actualReact.forwardRef(
    (
      { children }: { children?: React.ReactNode },
      ref: React.ForwardedRef<{ present: () => void; dismiss: () => void }>,
    ) => {
      actualReact.useImperativeHandle(ref, () => ({
        present: mockPresent,
        dismiss: mockDismiss,
      }));
      return actualReact.createElement(
        View,
        { testID: "model-sheet" },
        children,
      );
    },
  );
  BottomSheetModal.displayName = "MockBottomSheetModal";
  return { BottomSheetModal };
});

jest.mock("@/components/ui/icons", () => ({
  CheckIcon: () => null,
  ChevronDownIcon: () => null,
  CpuIcon: () => null,
  XIcon: () => null,
}));

jest.mock("react-native-gesture-handler", () => {
  const { Pressable } = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return { Pressable };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (component: unknown) => component,
}));

jest.mock("@/src/keyboard-controller", () => ({
  KeyboardController: {
    isVisible: () => false,
    dismiss: jest.fn(),
  },
}));

beforeEach(async () => {
  mockBillingTier = null;
  mockPresent.mockClear();
  mockDismiss.mockClear();
  (router.push as jest.Mock).mockClear();
  await setModelSelection(DEFAULT_MODEL_KEY);
});

describe("ComposerModelPicker", () => {
  it("changes work mode independently of the model", async () => {
    await render(<ComposerModelPicker />);
    await fireEvent.press(screen.getByRole("button", { name: "Work mode: Auto" }));
    expect(screen.getByRole("radio", { name: "Auto", checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Research" }));
    expect(mockSelect).toHaveBeenCalledWith("researcher");
    expect(mockDismiss).toHaveBeenCalledTimes(1);
    expect(getModelSelection()).toBe(DEFAULT_MODEL_KEY);
  });

  it("keeps model selection available without work modes for connected agents", async () => {
    setRemoteAgentSelection("agent");
    try {
      const { unmount } = await render(<ComposerModelPicker />);
      expect(screen.queryByText("Work mode")).toBeNull();
      expect(screen.getByText("GPT 6.3 Astra")).toBeTruthy();
      await unmount();
    } finally {
      setRemoteAgentSelection(null);
    }
  });

  it("defaults to Auto and switches between Auto, GPT 6.2 Sol, GPT 6 Luna, GPT 6.3 Astra, and Gemini 4 Neon High", async () => {
    await render(<ComposerModelPicker />);

    const trigger = screen.getByRole("button", { name: "Model: Auto" });
    await fireEvent.press(trigger);
    expect(mockPresent).toHaveBeenCalledTimes(1);

    expect(screen.getByText("GPT 6.2 Sol")).toBeTruthy();
    expect(screen.getByText("GPT 6 Luna")).toBeTruthy();
    expect(screen.getByText("GPT 6.3 Astra")).toBeTruthy();
    expect(screen.getByText("Gemini 4 Neon High")).toBeTruthy();
    expect(screen.getByText("Claude Sonnet 5.5")).toBeTruthy();
    expect(screen.getByText("Claude Opus 5.5")).toBeTruthy();

    await fireEvent.press(screen.getByText("Gemini 4 Neon High"));
    expect(getModelSelection()).toBe("gemini-4-neon-high");
    expect(mockDismiss).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Model: Gemini 4 Neon High" }),
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole("menuitem", { name: /^Auto\b/ }));
    expect(getModelSelection()).toBe("auto");
    expect(screen.getByRole("button", { name: "Model: Auto" })).toBeTruthy();

    await fireEvent.press(screen.getByText("GPT 6.2 Sol"));
    expect(getModelSelection()).toBe("gpt-6.2-sol");
    expect(
      screen.getByRole("button", { name: "Model: GPT 6.2 Sol" }),
    ).toBeTruthy();
  });

  it("shows Free and an upgrade action for a free account", async () => {
    mockBillingTier = "free";
    await render(<ComposerModelPicker />);

    expect(
      screen.getByRole("button", { name: "Model: Free" }),
    ).toBeTruthy();
    expect(screen.getByText("Unlock the full Pearl experience")).toBeTruthy();
    expect(screen.getByText("Every available model")).toBeTruthy();
    expect(screen.queryByText("Thinking level")).toBeNull();
    expect(screen.queryByText("Work mode")).toBeNull();
    expect(screen.queryByText("GPT 6.2 Sol")).toBeNull();
    expect(screen.queryByText("Claude Sonnet 5.5")).toBeNull();
    expect(getModelSelection()).toBe("auto");

    await fireEvent.press(
      screen.getByRole("button", { name: "Upgrade to Pearl Monthly" }),
    );
    expect(router.push).toHaveBeenCalledWith("/settings/billing");
  });
});
