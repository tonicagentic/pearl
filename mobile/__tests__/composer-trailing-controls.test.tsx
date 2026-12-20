import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

import { ComposerTrailingControls } from "@/components/assistant-ui/elements/composer-trailing-controls";

const mockSend = jest.fn();
const mockCancel = jest.fn();

type MockAuiState = {
  composer: {
    isEmpty: boolean;
    canSend: boolean;
    submission: unknown;
  };
  thread: {
    isRunning: boolean;
    capabilities: { cancel: boolean; queue: boolean };
    voice: unknown;
  };
};

let mockAuiState: MockAuiState = {
  composer: {
    isEmpty: false,
    canSend: true,
    submission: undefined,
  },
  thread: {
    isRunning: false,
    capabilities: { cancel: true, queue: true },
    voice: undefined,
  },
};

jest.mock("@assistant-ui/react-native", () => ({
  useAui: () => ({
    composer: {
      send: mockSend,
      cancel: mockCancel,
    },
  }),
  useAuiState: (selector: (state: MockAuiState) => unknown) =>
    selector(mockAuiState),
}));

jest.mock("react-native-gesture-handler", () => {
  const { Pressable } = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return { Pressable };
});

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock("@/components/ui/icons", () => ({
  SendIcon: () => null,
  StopIcon: () => null,
}));

jest.mock("@/components/ui/icon", () => ({
  Icon: () => null,
}));

beforeEach(() => {
  mockSend.mockClear();
  mockCancel.mockClear();
  mockAuiState = {
    composer: {
      isEmpty: false,
      canSend: true,
      submission: undefined,
    },
    thread: {
      isRunning: false,
      capabilities: { cancel: true, queue: true },
      voice: undefined,
    },
  };
});

describe("ComposerTrailingControls", () => {
  it("hides the send target entirely while the composer is empty, and reveals it with content", async () => {
    mockAuiState = {
      ...mockAuiState,
      composer: { isEmpty: true, canSend: false, submission: undefined },
    };
    const view = await render(
      <ComposerTrailingControls preparingAttachment={false} />,
    );
    expect(
      view.queryByRole("button", { name: "Send message" }),
    ).toBeNull();

    mockAuiState = {
      ...mockAuiState,
      composer: { isEmpty: false, canSend: true, submission: undefined },
    };
    await view.rerender(
      <ComposerTrailingControls preparingAttachment={false} />,
    );
    expect(
      view.getByRole("button", { name: "Send message" }),
    ).toBeTruthy();
  });

  it("does not send while an attachment is still uploading", async () => {
    const onSend = jest.fn();
    await render(
      <ComposerTrailingControls preparingAttachment onSend={onSend} />,
    );

    const button = screen.getByRole("button", { name: "Send message" });
    await fireEvent.press(button);

    expect(mockSend).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends and notifies onSend to dismiss the keyboard when canSend is true", async () => {
    const onSend = jest.fn();
    await render(
      <ComposerTrailingControls preparingAttachment={false} onSend={onSend} />,
    );

    const button = screen.getByRole("button", { name: "Send message" });
    await fireEvent.press(button);

    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("does not submit or dismiss a blocked Android draft", async () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, "OS", {
      value: "android",
      configurable: true,
    });
    mockAuiState = {
      ...mockAuiState,
      composer: {
        isEmpty: false,
        canSend: false,
        submission: undefined,
      },
    };
    const onSend = jest.fn();
    try {
      await render(
        <ComposerTrailingControls
          preparingAttachment={false}
          onSend={onSend}
        />,
      );

      const button = screen.getByRole("button", { name: "Send message" });
      await fireEvent.press(button);

      expect(mockSend).not.toHaveBeenCalled();
      expect(onSend).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, "OS", {
        value: originalOs,
        configurable: true,
      });
    }
  });
});
