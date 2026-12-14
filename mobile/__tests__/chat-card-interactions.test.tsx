import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { createContext } from "react";
import { AssistantInlineText } from "@/components/json-render/chat-json-render";
import { ComposerOwnsHitlContext } from "@/components/assistant-ui/elements/composer-owns-hitl";
import { ANSWER_THREAD_SAMPLES } from "@/src/thread-samples-answers";

const mockAppend = jest.fn();
const mockOpen = jest.fn();
const mockCopy = jest.fn();
const mockLink = jest.fn();
let mockText = "";
const mockRunning = createContext(false);

jest.mock("@assistant-ui/react-native", () => ({
  useAui: () => ({ thread: { append: mockAppend } }),
  useAuiState: (select: (state: unknown) => unknown) => {
    const running = jest.requireActual("react").useContext(mockRunning);
    return select({
      part: { type: "text", text: mockText },
      message: { id: "test", role: "assistant", status: { type: running ? "running" : "complete" } },
      thread: { isRunning: running },
    });
  },
}));
jest.mock("@/components/assistant-ui/elements/markdown-text", () => ({ MarkdownText: () => null }));
jest.mock("@/src/workspace-context", () => ({ useWorkspaceOptional: () => ({ chatId: "test", openPath: mockOpen }) }));
jest.mock("@/src/open-web-url", () => ({
  ...jest.requireActual("@/src/open-web-url"),
  openWebUrl: (url: string) => mockLink(url),
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: (s: string) => mockCopy(s) }));
jest.mock("expo-image", () => ({ Image: "Image" }));
jest.mock("expo-video", () => ({}));
jest.mock("expo-audio", () => ({}));
jest.mock("react-native-webview", () => ({ WebView: () => null }));
jest.mock("uniwind", () => ({
  withUniwind: (component: unknown) => component,
  useCSSVariable: () => "#111111",
}));
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "https://agent.invalid", getAuthCookie: () => null }));

function fixture(id: string) {
  mockText = ANSWER_THREAD_SAMPLES.find((sample) => sample.id === id)!
    .messages.find((message) => message.role === "assistant")!.content[0]!.text;
}

beforeEach(() => {
  jest.clearAllMocks();
});

test("opening a shortlist never sends a prompt, including on failure or retry", async () => {
  fixture("answer-shortlist");
  mockOpen.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await render(<AssistantInlineText />);
  expect(screen.getByText("+14 more entries")).toBeVisible();
  const file = screen.getByLabelText("Open Q1_Sponsor_Prospects.csv");
  await fireEvent.press(file);
  expect(mockOpen).toHaveBeenCalledWith("projects/field-notes/Q1_Sponsor_Prospects.csv");
  expect(screen.getByText(/couldn’t open file/i)).toBeVisible();
  await fireEvent.press(file);
  expect(screen.queryByText(/couldn’t open file/i)).toBeNull();
  expect(mockAppend).not.toHaveBeenCalled();
});

test("a failed copy can be retried; copied appears only after confirmation", async () => {
  fixture("answer-document-review");
  let confirm!: (ok: boolean) => void;
  mockCopy.mockRejectedValueOnce(new Error("offline")).mockImplementationOnce(
    () => new Promise<boolean>((resolve) => { confirm = resolve; }),
  );
  await render(<AssistantInlineText />);
  await fireEvent.press(screen.getByLabelText("Copy suggested language"));
  expect(screen.getByText("Retry")).toBeVisible();
  await fireEvent.press(screen.getByLabelText("Retry copy"));
  expect(screen.queryByText("Copied")).toBeNull();
  await act(async () => { confirm(true); });
  expect(screen.getByText("Copied")).toBeVisible();
});

test("pending composer approval leaves readable mail but no duplicate actions", async () => {
  fixture("answer-email-draft");
  await render(<ComposerOwnsHitlContext.Provider value><AssistantInlineText /></ComposerOwnsHitlContext.Provider>);
  expect(screen.getByText(/Thanks for today/)).toBeVisible();
  expect(screen.queryByText("Send")).toBeNull();
  expect(screen.queryByText("Save draft")).toBeNull();
});

test("a streaming card settles in place and permits one reply", async () => {
  fixture("answer-document-review");
  const view = await render(<mockRunning.Provider value><AssistantInlineText /></mockRunning.Provider>);
  expect(screen.getByRole("button", { name: "Draft redline email" })).toBeDisabled();
  await view.rerender(<mockRunning.Provider value={false}><AssistantInlineText /></mockRunning.Provider>);
  const draft = screen.getByRole("button", { name: "Draft redline email" });
  await fireEvent.press(draft);
  await fireEvent.press(draft);
  expect(mockAppend).toHaveBeenCalledTimes(1);
});

test("a source with a web URL opens in the browser, not a chat reply", async () => {
  fixture("answer-daily");
  await render(<AssistantInlineText />);
  await fireEvent.press(screen.getByText("Reuters"));
  expect(mockLink).toHaveBeenCalledWith("https://example.com/markets");
  expect(mockAppend).not.toHaveBeenCalled();
});
