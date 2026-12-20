/* eslint-disable @typescript-eslint/no-require-imports, import/first */
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// Minimal host stand-ins: this suite exercises selection logic, not layout.
jest.mock("react-native", () => {
  const ReactLocal = require("react");
  const View = jest.fn(({ children, ...props }) =>
    ReactLocal.createElement("View", props, children),
  );
  const Pressable = jest.fn(({ children, ...props }) =>
    ReactLocal.createElement(
      "Pressable",
      props,
      typeof children === "function" ? children({ pressed: false }) : children,
    ),
  );
  const FlatList = jest.fn(
    ({ data, renderItem, keyExtractor, ListEmptyComponent }) =>
      ReactLocal.createElement(
        "FlatList",
        null,
        !data || data.length === 0
          ? ListEmptyComponent
          : data.map((item, index) =>
              ReactLocal.createElement(
                ReactLocal.Fragment,
                {
                  key: keyExtractor ? keyExtractor(item, index) : String(index),
                },
                renderItem({ item, index }),
              ),
            ),
      ),
  );
  const Modal = jest.fn(({ visible, children }) =>
    visible ? ReactLocal.createElement("Modal", null, children) : null,
  );
  return {
    ActivityIndicator: () =>
      ReactLocal.createElement("ActivityIndicator"),
    FlatList,
    Linking: { openSettings: jest.fn(async () => {}), openURL: jest.fn() },
    Modal,
    Pressable,
    StyleSheet: {
      create: (styles) => styles,
      flatten: (style) =>
        Array.isArray(style) ? Object.assign({}, ...style) : style,
    },
    View,
  };
});
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({
  ChevronLeftIcon: () => null,
  ImageIcon: () => null,
}));
jest.mock("@/components/ui/image", () => ({ Image: () => null }));
jest.mock("@/components/ui/text", () => {
  const ReactLocal = require("react");
  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      ReactLocal.createElement("Text", null, children),
  };
});
jest.mock("expo-media-library/legacy", () => {
  const makeAsset = (id: string, filename: string) => ({
    id,
    filename,
    uri: `ph://${id}`,
    mediaType: "photo",
    width: 100,
    height: 100,
    creationTime: 0,
    modificationTime: 0,
    duration: 0,
  });
  const assets = [
    makeAsset("1", "a.jpg"),
    makeAsset("2", "b.jpg"),
    makeAsset("3", "c.jpg"),
    makeAsset("4", "d.jpg"),
  ];
  return {
    MediaType: { photo: "photo", video: "video", audio: "audio", unknown: "unknown" },
    SortBy: { creationTime: "creationTime", default: "default" },
    getPermissionsAsync: jest.fn(async () => ({
      granted: true,
      canAskAgain: true,
      accessPrivileges: "all",
      status: "granted",
      expires: "never",
    })),
    requestPermissionsAsync: jest.fn(async () => ({
      granted: true,
      canAskAgain: true,
      accessPrivileges: "all",
      status: "granted",
      expires: "never",
    })),
    presentPermissionsPickerAsync: jest.fn(async () => {}),
    getAssetsAsync: jest.fn(async () => ({
      assets,
      endCursor: "4",
      hasNextPage: false,
      totalCount: assets.length,
    })),
    getAssetInfoAsync: jest.fn(
      async (asset: { filename: string; uri: string }) => ({
        localUri: `file:///resolved/${asset.filename}`,
        uri: asset.uri,
      }),
    ),
  };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ComposerPhotoPicker } from "@/components/assistant-ui/elements/composer-photo-picker";

describe("ComposerPhotoPicker", () => {
  it("numbers selections in tap order and enforces the cap", async () => {
    const onAdd = jest.fn();
    const view = await render(
      <ComposerPhotoPicker
        visible
        maxSelect={2}
        onClose={() => {}}
        onAdd={onAdd}
      />,
    );
    await act(async () => {});

    await act(async () => {
      fireEvent.press(view.getByLabelText("Select b.jpg"));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText("Select a.jpg"));
    });

    // Badges follow tap order, not grid order.
    expect(view.getByText("1")).toBeTruthy();
    expect(view.getByText("2")).toBeTruthy();

    // Third selection is capped: tapping does nothing, Add stays at 2.
    await act(async () => {
      fireEvent.press(view.getByLabelText("Select c.jpg"));
    });
    expect(view.queryByText("3")).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByLabelText("Add 2 photos"));
    });

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0]?.[0]).toEqual([
      { uri: "file:///resolved/b.jpg", width: 100, height: 100, fileName: "b.jpg" },
      { uri: "file:///resolved/a.jpg", width: 100, height: 100, fileName: "a.jpg" },
    ]);
  });

  it("removing a selection renumbers the rest", async () => {
    const view = await render(
      <ComposerPhotoPicker
        visible
        maxSelect={4}
        onClose={() => {}}
        onAdd={() => {}}
      />,
    );
    await act(async () => {});

    await act(async () => {
      fireEvent.press(view.getByLabelText("Select a.jpg"));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText("Select b.jpg"));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText("Deselect a.jpg"));
    });

    expect(view.getByText("1")).toBeTruthy();
    expect(view.queryByText("2")).toBeNull();
    expect(view.getByLabelText("Add 1 photo")).toBeTruthy();
  });
});
