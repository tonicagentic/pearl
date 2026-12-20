import { render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

import { DriveFileCard } from "@/components/assistant-ui/elements/drive-file-card";

jest.mock("uniwind", () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => "#888888",
}));

jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@/src/workspace-context", () => ({
  useWorkspaceOptional: () => ({ openPath: jest.fn() }),
}));
jest.mock("@/src/open-web-url", () => ({ openWebUrl: jest.fn() }));

const mockDownload = jest.fn(async () => "file:///cache/demo.m4a");
jest.mock("@/src/drive-files", () => ({
  downloadDriveFileToCache: (...args: unknown[]) => mockDownload(...args),
  fetchDriveFileMeta: jest.fn(async () => null),
  fetchDriveFileText: jest.fn(async () => null),
}));

const mockPlayer = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn() };
jest.mock("expo-audio", () => ({
  useAudioPlayer: () => mockPlayer,
  useAudioPlayerStatus: () => ({
    playing: false,
    didJustFinish: false,
    currentTime: 0,
    duration: 12,
  }),
}));

describe("DriveFileCard", () => {
  it("renders an audio player for a Drive song", async () => {
    await render(
      <DriveFileCard
        file={{
          id: "1AbCDefGhijkLMNOP",
          name: "Pointing Fingers (v5).m4a",
          mimeType: "audio/mp4",
          size: "2048",
        }}
      />,
    );

    expect(screen.getByText("Pointing Fingers (v5).m4a")).toBeTruthy();
    await waitFor(() => {
      expect(mockDownload).toHaveBeenCalledWith({
        fileId: "1AbCDefGhijkLMNOP",
        name: "Pointing Fingers (v5).m4a",
      });
    });
    expect(screen.getByLabelText("Play")).toBeTruthy();
  });
});
