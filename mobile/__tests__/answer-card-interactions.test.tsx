import { fireEvent, render } from "@testing-library/react-native";
import { router } from "expo-router";
import { CoderSettledReceipt } from "@/components/assistant-ui/elements/coder-receipt";
import { VideoPlayer } from "@/components/assistant-ui/elements/media-player";
import { LiveWebPreview } from "@/components/assistant-ui/elements/web-preview";
import { creativeMobileCards } from "@/components/json-render/creative-cards";
import { devopsMobileCards } from "@/components/json-render/devops-cards";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#82adff" }));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/components/ui/image", () => ({ Image: () => null }));
jest.mock("react-native-webview", () => {
  const React = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  return {
    WebView: (props: object) => React.createElement(View, { ...props, testID: "frame" }),
  };
});

const mockPlayer = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn() };
const mockStatus = { playing: false, didJustFinish: false, currentTime: 0, duration: 30 };
jest.mock("expo-audio", () => ({
  useAudioPlayer: () => mockPlayer,
  useAudioPlayerStatus: () => mockStatus,
}));
const mockVideo = {
  status: "readyToPlay",
  addListener: () => ({ remove: jest.fn() }),
  play: jest.fn(),
};
jest.mock("expo-video", () => ({
  useVideoPlayer: () => mockVideo,
  VideoView: jest.requireActual("react-native").View,
}));

const { DeploymentList, PullRequest, VercelProject } = devopsMobileCards;
const { AudioPlayback, Slides, IndicatorCard } = creativeMobileCards;
const url = "https://preview.example.org";

test("deployment rows and sources only open valid HTTPS destinations in the app", async () => {
  const items = [url, "http://invalid.test", "https://", "javascript:void(0)", null].map(
    (url) => ({ environment: "preview", state: "ready", url }),
  );
  const view = await render(<DeploymentList element={{ props: { items } }} />);
  await fireEvent.press(view.getByRole("link"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/browser", params: { url } });
  await view.rerender(
    <PullRequest element={{ props: { title: "Update", number: 12, url } }} />,
  );
  await fireEvent.press(view.getByRole("link", { name: "#12 Update" }));
  expect(router.push).toHaveBeenCalledTimes(2);
  await view.rerender(<IndicatorCard element={{ props: { title: "Sales", source: url } }} />);
  expect(view.getByRole("link")).toBeTruthy();
});

test("production and latest links are distinct when appropriate", async () => {
  const project = (latest: string) => (
    <VercelProject
      element={{ props: { productionUrl: url, latestDeploy: { state: "ready", url: latest } } }}
    />
  );
  const view = await render(project(`${url}/`));
  expect(view.getAllByRole("link")).toHaveLength(1);
  await view.rerender(project(`${url}/different`));
  expect(view.getAllByRole("link")).toHaveLength(2);
});

test("slide buttons select content and reflect a new deck index", async () => {
  const slides = [{ title: "One", bullets: ["First"] }, { title: "Two", notes: "Second" }];
  const deck = (index: number) => <Slides element={{ props: { slides, index } }} />;
  const view = await render(deck(1));
  expect(view.getByText("Notes: Second")).toBeTruthy();
  await fireEvent.press(view.getByRole("button", { name: "Slide 1: One" }));
  expect(view.getByText("First")).toBeTruthy();
  expect(view.getByRole("button", { name: "Slide 1: One", selected: true })).toBeTruthy();
  await view.rerender(deck(9));
  expect(view.getByText("Notes: Second")).toBeTruthy();
});

test("audio resumes without seeking and rewinds only after native completion", async () => {
  const audio = () => <AudioPlayback element={{ props: { src: `${url}/song.mp3` } }} />;
  const view = await render(audio());
  await fireEvent.press(view.getByRole("button", { name: "Play" }));
  Object.assign(mockStatus, { playing: true, currentTime: 12 });
  await view.rerender(audio());
  await fireEvent.press(view.getByRole("button", { name: "Pause" }));
  expect(mockPlayer.pause).toHaveBeenCalledTimes(1);
  mockStatus.playing = false;
  await view.rerender(audio());
  await fireEvent.press(view.getByRole("button", { name: "Play" }));
  expect(mockPlayer.seekTo).not.toHaveBeenCalled();
  mockStatus.didJustFinish = true;
  await view.rerender(audio());
  await fireEvent.press(view.getByRole("button", { name: "Replay" }));
  expect(mockPlayer.seekTo).toHaveBeenCalledWith(0);
  expect(mockPlayer.play).toHaveBeenCalledTimes(3);
});

test("video poster starts playback once and hands off to native controls", async () => {
  const view = await render(
    <VideoPlayer src={`${url}/clip.mp4`} title="Tour" poster={`${url}/poster.png`} />,
  );
  expect(mockVideo.play).not.toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText("Play Tour"));
  expect(mockVideo.play).toHaveBeenCalledTimes(1);
  expect(view.queryByLabelText("Play Tour")).toBeNull();
  expect(view.getByLabelText("Tour").props.nativeControls).toBe(true);
});

test("HTTP and native failures stop loading; retry mounts a fresh preview", async () => {
  const view = await render(<LiveWebPreview url={url} />);
  expect(view.getByText("Loading preview")).toBeTruthy();
  await fireEvent(view.getByTestId("frame"), "httpError", { nativeEvent: { statusCode: 503 } });
  expect(view.getByText(/HTTP 503/)).toBeTruthy();
  expect(view.queryByText("Loading preview")).toBeNull();
  expect(view.queryByLabelText("Reload preview")).toBeNull();
  await fireEvent.press(view.getByLabelText("Retry preview"));
  await fireEvent(view.getByTestId("frame"), "error", { nativeEvent: { description: "Offline" } });
  expect(view.getByText("Offline")).toBeTruthy();
  await fireEvent.press(view.getByLabelText("Retry preview"));
  await fireEvent(view.getByTestId("frame"), "load");
  expect(view.getByLabelText("Reload preview")).toBeTruthy();
  expect(view.queryByText("Loading preview")).toBeNull();
  await fireEvent.press(view.getByLabelText("Reload preview"));
  expect(view.getByText("Loading preview")).toBeTruthy();
  await view.rerender(<LiveWebPreview url="https://" />);
  expect(view.queryByTestId("frame")).toBeNull();
  expect(view.queryByRole("link")).toBeNull();
});

test("missing native WebView stops loading without offering a dead reload", async () => {
  const module = jest.requireMock("react-native-webview");
  const original = module.WebView;
  module.WebView = null;
  try {
    const view = await render(<LiveWebPreview url={url} />);
    expect(view.getByText(/Inline preview unavailable/)).toBeTruthy();
    expect(view.queryByText("Loading preview")).toBeNull();
    expect(view.queryByLabelText("Reload preview")).toBeNull();
    expect(view.getByLabelText("Open preview")).toBeTruthy();
  } finally {
    module.WebView = original;
  }
});

test("protected coder previews have no reload; long file lists expand in place", async () => {
  const files = Array.from({ length: 5 }, (_, i) => ({
    path: `src/${i}.ts`,
    additions: 1,
    deletions: 2,
  }));
  const view = await render(
    <CoderSettledReceipt
      handoff={{ summary: "Updated files", files, preview: { url, authWall: true } }}
    />,
  );
  expect(view.queryByTestId("frame")).toBeNull();
  expect(view.queryByLabelText("Reload preview")).toBeNull();
  expect(view.getByLabelText("Open preview")).toBeTruthy();
  expect(view.getByText("+5")).toBeTruthy();
  expect(view.queryByText("src/4.ts")).toBeNull();
  await fireEvent.press(view.getByText("Show all 5 files"));
  expect(view.getByText("src/4.ts")).toBeTruthy();
});
