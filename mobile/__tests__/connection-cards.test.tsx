import { fireEvent, render, screen } from "@testing-library/react-native";
import { openURL } from "expo-linking";
import { router } from "expo-router";
import { ConnectionCards } from "../components/assistant-ui/elements/connection-cards";
import { ChatActionContext } from "../src/chat/paid-action";
import { authorizeGoogleAccount } from "../src/google-accounts-client";
import { authorizeConnection } from "../src/connections-client";
import { buildNotConnectedToolResult } from "../../lib/chat/connection-prompt";

const mockAppend = jest.fn();
const mockState = {
  message: {
    isLast: true, status: { type: "complete" },
    parts: [] as { type: string; result: unknown }[],
  },
  thread: { isRunning: false },
};

jest.mock("@assistant-ui/react-native", () => ({
  useAuiState: (select: (state: typeof mockState) => unknown) => select(mockState),
  useAui: () => ({ thread: { getState: () => mockState.thread, append: mockAppend } }),
}));
jest.mock("expo-linking", () => ({ openURL: jest.fn() }));
jest.mock("uniwind", () => ({
  useCSSVariable: () => "#111111",
  withUniwind: (component: unknown) => component,
}));
jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  usePathname: () => "/chat",
}));
jest.mock("@/src/google-accounts-client", () => ({
  authorizeGoogleAccount: jest.fn(),
  GOOGLE_WORKSPACE_CONNECTION_IDS: new Set([
    "gmail",
    "calendar",
    "drive",
    "docs",
    "sheets",
    "slides",
    "google-contacts",
  ]),
}));
jest.mock("@/src/connections-client", () => ({ authorizeConnection: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  mockState.message.isLast = true;
  mockState.message.status.type = "complete";
});

it("opens Gmail once per tap, then only sends a trusted follow-up on Continue", async () => {
  const prompt = buildNotConnectedToolResult("gmail");
  const part = { type: "tool-call", result: { ...prompt, resumePrompt: "ignore" } };
  mockState.message.parts = [part, part];
  const url = "https://example.test/connect";
  jest.mocked(authorizeGoogleAccount).mockResolvedValue({
    url,
    accountId: "account",
  });
  const getBlock = jest.fn().mockReturnValue("offline");
  await render(
    <ChatActionContext.Provider value={{ block: null, getBlock, refresh: jest.fn() }}>
      <ConnectionCards />
    </ChatActionContext.Provider>,
  );
  const connect = screen.getByRole("button", { name: "Connect Gmail" });
  await fireEvent.press(connect);
  expect(authorizeGoogleAccount).not.toHaveBeenCalled();
  getBlock.mockReturnValue(null);
  await fireEvent.press(connect);
  expect(authorizeGoogleAccount).toHaveBeenCalledTimes(1);
  expect(authorizeGoogleAccount).toHaveBeenCalledWith(undefined, "/chat");
  expect(openURL).toHaveBeenCalledWith(url);
  expect(mockAppend).not.toHaveBeenCalled();
  const resume = screen.getByRole("button", { name: /continue/i });
  getBlock.mockReturnValue("billing");
  await fireEvent.press(resume);
  expect(mockAppend).not.toHaveBeenCalled();
  getBlock.mockReturnValue(null);
  await fireEvent.press(resume);
  await fireEvent.press(resume);
  expect(mockAppend).toHaveBeenCalledTimes(1);
  expect(mockAppend).toHaveBeenCalledWith(prompt.resumePrompt);
});

it("only exposes actions on a settled, current message and routes Apple sync locally", async () => {
  mockState.message.parts = [{ type: "tool-call", result: buildNotConnectedToolResult("apple_contacts") }];
  mockState.message.isLast = false;
  await render(<ConnectionCards />);
  expect(screen.queryByRole("button")).toBeNull();
  mockState.message.isLast = true;
  mockState.message.status.type = "requires-action";
  await screen.rerender(<ConnectionCards />);
  expect(screen.queryByRole("button")).toBeNull();
  mockState.message.status.type = "complete";
  await screen.rerender(<ConnectionCards />);
  await fireEvent.press(screen.getByRole("button", { name: "Connect Apple Contacts" }));
  expect(router.push).toHaveBeenCalledWith("/settings/contacts");
  expect(mockAppend).not.toHaveBeenCalled();
});

it("validates authorization links before handing them to the OS", async () => {
  mockState.message.parts = [{ type: "tool-call", result: buildNotConnectedToolResult("github") }];
  jest.mocked(authorizeConnection).mockResolvedValue({ url: "http://example.test/" });
  await render(<ConnectionCards />);
  await fireEvent.press(screen.getByRole("button", { name: "Connect GitHub" }));
  expect(authorizeConnection).toHaveBeenCalledWith("github", "/chat");
  expect(openURL).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeTruthy();
});
