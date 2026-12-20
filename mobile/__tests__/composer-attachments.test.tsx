/* eslint-disable @typescript-eslint/no-require-imports, import/first */
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/image", () => ({ Image: () => null }));
jest.mock("@/components/ui/text", () => {
  const ReactLocal = require("react");
  const { Text: RNText } = require("react-native");
  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      ReactLocal.createElement(RNText, null, children),
  };
});
jest.mock("uniwind", () => ({
  useCSSVariable: () => "#fff",
  withUniwind: (component: unknown) => component,
}));
jest.mock("expo-image-manipulator", () => ({
  ImageManipulator: {
    manipulate: () => ({
      resize: () => {},
      renderAsync: async () => ({
        saveAsync: async () => ({ base64: "aGVsbG8=" }),
        release: () => {},
      }),
      release: () => {},
    }),
  },
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(async () => ({
    canceled: false,
    assets: [
      { uri: "file://a.jpg", width: 100, height: 100, fileName: "a.jpg" },
    ],
  })),
  launchCameraAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("@/src/keyboard-controller", () => ({
  KeyboardController: {
    isVisible: () => false,
    dismiss: jest.fn(async () => {}),
  },
}));
jest.mock("@/src/composer-input-focus", () => ({
  focusComposerInput: jest.fn(),
}));
jest.mock("@/components/assistant-ui/elements/composer-camera", () => ({
  ComposerCamera: () => null,
}));
jest.mock("@/components/assistant-ui/elements/composer-photo-picker", () => {
  const ReactLocal = require("react");
  const { Button } = require("react-native");
  return {
    ComposerPhotoPicker: ({
      visible,
      onAdd,
    }: {
      visible: boolean;
      onAdd: (photos: unknown[]) => void;
    }) =>
      visible
        ? ReactLocal.createElement(Button, {
            title: "add picked photo",
            onPress: () =>
              onAdd([
                {
                  uri: "file://a.jpg",
                  width: 100,
                  height: 100,
                  fileName: "a.jpg",
                },
              ]),
          })
        : null,
  };
});
jest.mock("expo-document-picker", () => ({}));
jest.mock("@/src/media-disk-cache", () => ({
  seedMediaCache: jest.fn(),
  useDisplayMediaUri: (uri: string) => uri,
}));
jest.mock("@/src/image-attachment", () => ({
  uploadImageAttachment: jest.fn(async () => "https://example.com/a.jpg"),
}));
jest.mock("@/src/pdf-attachment", () => ({ uploadPdfAttachment: jest.fn() }));
jest.mock("@/src/file-attachment", () => ({
  isSupportedAttachment: () => true,
  uploadFileAttachment: jest.fn(),
}));
jest.mock("@/src/media-actions", () => ({ shareRemoteMedia: jest.fn() }));
jest.mock("@/components/image-viewer", () => ({
  ImageViewer: () => null,
  measureViewerOrigin: jest.fn(),
}));
jest.mock("@/src/preview-composer-attachment", () => ({
  previewComposerAttachment: jest.fn(),
}));
jest.mock("@/components/assistant-ui/elements/attachment-menu", () => {
  const ReactLocal = require("react");
  const { Button } = require("react-native");
  return {
    AttachmentMenu: ({ onChoosePhoto }: { onChoosePhoto: () => void }) =>
      ReactLocal.createElement(Button, {
        title: "photos",
        onPress: onChoosePhoto,
      }),
  };
});

jest.mock("@assistant-ui/react-native", () => {
  const ReactLocal = require("react");
  const listeners = new Set<() => void>();
  const state = {
    attachments: [] as {
      id: string;
      name: string;
      contentType: string;
      type: string;
      content: unknown[];
    }[],
    current: null as null | {
      id: string;
      name: string;
      contentType: string;
      type: string;
      content: unknown[];
    },
  };
  const notify = () => listeners.forEach((listener) => listener());
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const build = () => ({
    composer: {
      attachments: state.attachments,
      isEditing: true,
      text: "",
      isEmpty: state.attachments.length === 0,
    },
    attachment: state.current ?? {
      name: "",
      contentType: "",
      type: "document",
      content: [],
    },
    message: { attachments: [], submission: undefined, role: "user" },
    thread: {
      isRunning: false,
      messages: [],
      capabilities: { cancel: true },
    },
  });
  const useAuiState = (selector: (value: ReturnType<typeof build>) => unknown) =>
    ReactLocal.useSyncExternalStore(subscribe, () => selector(build()));
  const useAui = () => ({
    composer: {
      addAttachment: async (attachment: {
        name: string;
        contentType: string;
        type: string;
        content: unknown[];
      }) => {
        state.attachments = [
          ...state.attachments,
          { ...attachment, id: `id-${state.attachments.length}` },
        ];
        notify();
      },
      clearAttachments: async () => {
        state.attachments = [];
        notify();
      },
      getState: () => ({ text: "", attachments: state.attachments }),
      setText: () => {},
    },
  });
  const AuiIf = ({
    condition,
    children,
  }: {
    condition: (value: ReturnType<typeof build>) => boolean;
    children: React.ReactNode;
  }) => (useAuiState(condition) ? children : null);
  const ComposerPrimitive = {
    Root: ({ children }: { children: React.ReactNode }) => children,
    Attachments: ({
      children,
    }: {
      children: (arg: { attachment: unknown }) => React.ReactNode;
    }) =>
      ReactLocal.createElement(
        ReactLocal.Fragment,
        null,
        state.attachments.map((attachment, index) => {
          state.current = attachment;
          return ReactLocal.createElement(
            ReactLocal.Fragment,
            { key: attachment.id ?? index },
            children({ get attachment() { return attachment; } }),
          );
        }),
      ),
  };
  const AttachmentPrimitive = {
    Root: ({ children }: { children: React.ReactNode }) => children,
    Name: () => null,
    Remove: ({ children }: { children?: React.ReactNode }) => children ?? null,
  };
  const MessagePrimitive = {
    Root: ({ children }: { children: React.ReactNode }) => children,
    Attachments: () => null,
  };
  return {
    __esModule: true,
    useAui,
    useAuiState,
    AuiIf,
    ComposerPrimitive,
    AttachmentPrimitive,
    MessagePrimitive,
    __setState: (attachments: typeof state.attachments) => {
      state.attachments = attachments;
      notify();
    },
    __getState: () => state,
  };
});

import { act, cleanup, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import {
  ComposerAddAttachment,
  ComposerAttachments,
} from "@/components/assistant-ui/elements/attachment.aui";
import {
  clearPendingAttachments,
  getPendingAttachments,
  setPendingAttachments,
} from "@/src/pending-attachments";

const aui = jest.requireMock("@assistant-ui/react-native");

function ComposerPair({
  chatId,
  sessionKey,
  ownerRef,
}: {
  chatId: string;
  sessionKey: string;
  ownerRef: { current: string | null; seen: boolean };
}) {
  return (
    <>
      <ComposerAttachments conversationId={chatId} ownerRef={ownerRef} />
      <ComposerAddAttachment
        preparing={false}
        onPreparingChange={() => {}}
        conversationId={chatId}
        resetKey={sessionKey}
        ownerRef={ownerRef}
      />
    </>
  );
}

const draft = (name: string) => ({
  name,
  contentType: "image/jpeg",
  type: "image" as const,
  content: [{ type: "image" as const, image: "https://example.com/x.jpg" }],
});

const attachment = (name: string) => ({
  id: `id-${name}`,
  name,
  contentType: "image/jpeg",
  type: "image",
  content: [{ type: "image", image: "https://example.com/x.jpg" }],
});

afterEach(() => {
  cleanup();
});

describe("composer attachments across chats", () => {
  it("restores the destination chat's attachments instead of leaking the previous chat", async () => {
    clearPendingAttachments("chat-a");
    clearPendingAttachments("chat-b");
    setPendingAttachments("chat-a", [draft("a.jpg")]);
    setPendingAttachments("chat-b", [draft("b.jpg")]);

    const ownerRef = { current: "chat-a" as string | null, seen: false };
    await act(async () => {
      aui.__setState([attachment("a.jpg")]);
    });
    const view = await render(
      <ComposerPair chatId="chat-a" sessionKey="chat-a:0" ownerRef={ownerRef} />,
    );
    await act(async () => {});

    await view.rerender(
      <ComposerPair chatId="chat-b" sessionKey="chat-b:0" ownerRef={ownerRef} />,
    );
    await act(async () => {});

    expect(getPendingAttachments("chat-b").map((item) => item.name)).toEqual([
      "b.jpg",
    ]);
    expect(
      aui.__getState().attachments.map((item: { name: string }) => item.name),
    ).toEqual(["b.jpg"]);

    await view.rerender(
      <ComposerPair chatId="chat-a" sessionKey="chat-a:1" ownerRef={ownerRef} />,
    );
    await act(async () => {});

    expect(getPendingAttachments("chat-a").map((item) => item.name)).toEqual([
      "a.jpg",
    ]);
    expect(
      aui.__getState().attachments.map((item: { name: string }) => item.name),
    ).toEqual(["a.jpg"]);
  });

  it("claims an already-mounted composer and clears the store on removal", async () => {
    clearPendingAttachments("chat-b");
    setPendingAttachments("chat-b", [draft("b.jpg")]);
    await act(async () => {
      aui.__setState([attachment("b.jpg")]);
    });
    const ownerRef = { current: null as string | null, seen: false };
    await render(
      <ComposerPair chatId="chat-b" sessionKey="chat-b:0" ownerRef={ownerRef} />,
    );
    await act(async () => {});

    expect(ownerRef.current).toBe("chat-b");
    expect(getPendingAttachments("chat-b").map((item) => item.name)).toEqual([
      "b.jpg",
    ]);

    await act(async () => {
      aui.__setState([]);
    });
    await act(async () => {});
    expect(getPendingAttachments("chat-b")).toEqual([]);
  });

  it("clears stale attachments when a new chat session starts", async () => {
    clearPendingAttachments("chat-a");
    setPendingAttachments("chat-a", [draft("a.jpg")]);
    const ownerRef = { current: "chat-a" as string | null, seen: false };
    await act(async () => {
      aui.__setState([attachment("a.jpg")]);
    });
    const view = await render(
      <ComposerPair chatId="chat-a" sessionKey="chat-a:0" ownerRef={ownerRef} />,
    );
    await act(async () => {});

    // newChat() clears durable drafts before bumping the session key.
    clearPendingAttachments("chat-a");
    await view.rerender(
      <ComposerPair chatId="chat-a" sessionKey="chat-a:1" ownerRef={ownerRef} />,
    );
    await act(async () => {});

    expect(aui.__getState().attachments).toEqual([]);
  });

  it("keeps a freshly picked attachment visible in the composer", async () => {
    clearPendingAttachments("chat-a");
    const ownerRef = { current: null as string | null, seen: false };
    const view = await render(
      <ComposerPair chatId="chat-a" sessionKey="chat-a:0" ownerRef={ownerRef} />,
    );

    await act(async () => {
      fireEvent.press(view.getByText("photos"));
    });
    await act(async () => {
      fireEvent.press(view.getByText("add picked photo"));
    });
    await act(async () => {});

    expect(view.getByLabelText("Preview a.jpg")).toBeTruthy();
    expect(getPendingAttachments("chat-a").map((item) => item.name)).toEqual([
      "a.jpg",
    ]);
  });
});

describe("optimistic attachment uploads", () => {
  const uploadMock = jest.requireMock("@/src/image-attachment")
    .uploadImageAttachment as jest.Mock;

  beforeEach(() => {
    uploadMock.mockReset();
    uploadMock.mockResolvedValue("https://example.com/a.jpg");
  });

  async function pickOnePhoto() {
    clearPendingAttachments("chat-a");
    await act(async () => {
      aui.__setState([]);
    });
    const ownerRef = { current: null as string | null, seen: false };
    const view = await render(
      <ComposerPair chatId="chat-a" sessionKey="chat-a:0" ownerRef={ownerRef} />,
    );
    await act(async () => {
      fireEvent.press(view.getByText("photos"));
    });
    return view;
  }

  it("renders the thumbnail with uploading status before the upload resolves", async () => {
    let resolveUpload: (value: string) => void = () => {};
    uploadMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveUpload = resolve;
        }),
    );
    const view = await pickOnePhoto();

    await act(async () => {
      fireEvent.press(view.getByText("add picked photo"));
    });

    // Thumbnail is already in the tray while the upload is still in flight.
    expect(view.getByLabelText("Preview a.jpg")).toBeTruthy();
    expect(getPendingAttachments("chat-a")[0]?.status).toBe("uploading");

    await act(async () => {
      resolveUpload("https://example.com/a.jpg");
    });
    await act(async () => {});

    expect(getPendingAttachments("chat-a")[0]?.status).toBe("ready");
    expect(getPendingAttachments("chat-a")[0]?.content).toEqual([
      { type: "image", image: "https://example.com/a.jpg" },
    ]);
  });

  it("marks the draft failed when the upload rejects, and retry recovers it", async () => {
    uploadMock.mockRejectedValueOnce(new Error("network down"));
    const view = await pickOnePhoto();

    await act(async () => {
      fireEvent.press(view.getByText("add picked photo"));
    });
    await act(async () => {});

    expect(getPendingAttachments("chat-a")[0]?.status).toBe("failed");

    await act(async () => {
      fireEvent.press(view.getByLabelText("Retry uploading a.jpg"));
    });
    await act(async () => {});

    expect(uploadMock).toHaveBeenCalledTimes(2);
    expect(getPendingAttachments("chat-a")[0]?.status).toBe("ready");
  });
});
