import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { AiTraceSharingSection } from "@/components/settings/ai-trace-sharing-section";
import { authedJson } from "@/src/http";

// Match Metro's React resolution for hooks in the shared web tree.
jest.mock(require.resolve("react", { paths: [__dirname + "/../../lib"] }), () =>
  jest.requireActual("react"));

let mockViewerId = "account-one";
let mockOffline = false;
let mockAnonymous = false;
jest.mock("@/src/auth", () => ({
  useAuth: () => ({ signedIn: true, viewerId: mockViewerId, isAnonymous: mockAnonymous }),
}));
jest.mock("@/src/network-status", () => ({
  useNetworkStatus: () => ({ offline: mockOffline }),
}));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/src/navigation-theme", () => ({ usePearlHairlineBorder: () => "#111111" }));
jest.mock("@/src/http", () => ({ authedJson: jest.fn() }));

const request = jest.mocked(authedJson);
const traceSwitch = () => screen.getByRole("switch", { name: "Share AI traces" });
const change = (value: boolean) => fireEvent(traceSwitch(), "valueChange", value);

beforeEach(() => {
  request.mockReset();
  mockViewerId = "account-one";
  mockOffline = false;
  mockAnonymous = false;
});

test("shows the disclosure and waits for authenticated GET and POST confirmation", async () => {
  let load!: (value: unknown) => void;
  let save!: (value: unknown) => void;
  request
    .mockReturnValueOnce(new Promise((resolve) => { load = resolve; }))
    .mockReturnValueOnce(new Promise((resolve) => { save = resolve; }))
    .mockResolvedValueOnce({ shareAiTraces: false });

  await render(<AiTraceSharingSection />);
  expect(screen.getByText(/model inputs, outputs, and usage to PostHog/)).toBeOnTheScreen();
  expect(traceSwitch()).toBeDisabled();
  expect(traceSwitch()).not.toBeChecked();
  expect(request).toHaveBeenLastCalledWith("/api/diagnostics-settings",
    expect.objectContaining({ cache: "no-store" }));

  await act(() => load({ shareAiTraces: false, shareDiagnostics: true }));
  expect(traceSwitch()).toBeEnabled();
  expect(traceSwitch()).not.toBeChecked();
  await change(true);
  expect(traceSwitch()).toBeDisabled();
  expect(traceSwitch()).not.toBeChecked();
  expect(request).toHaveBeenLastCalledWith("/api/diagnostics-settings",
    expect.objectContaining({ method: "POST", json: { shareAiTraces: true } }));

  await act(() => save({ shareAiTraces: true, shareDiagnostics: false }));
  expect(traceSwitch()).toBeEnabled();
  expect(traceSwitch()).toBeChecked();
  await change(false);
  expect(traceSwitch()).not.toBeChecked();
  expect(request).toHaveBeenLastCalledWith("/api/diagnostics-settings",
    expect.objectContaining({ method: "POST", json: { shareAiTraces: false } }));
});

test("reloads after failed saves without retrying the write or changing the displayed consent", async () => {
  request
    .mockResolvedValueOnce({ shareAiTraces: true })
    .mockRejectedValueOnce(new Error("Network request failed"))
    .mockResolvedValueOnce({ shareAiTraces: true });

  await render(<AiTraceSharingSection />);
  await change(false);
  expect(screen.getByText(/Couldn’t confirm the change/)).toBeOnTheScreen();
  expect(traceSwitch()).toBeChecked();
  expect(traceSwitch()).toBeDisabled();

  await fireEvent.press(screen.getByRole("button", { name: "Reload setting" }));
  expect(traceSwitch()).toBeEnabled();
  expect(traceSwitch()).toBeChecked();
  expect(request.mock.calls.map(([, options]) => options?.method ?? "GET"))
    .toEqual(["GET", "POST", "GET"]);
});

test("does not load or update consent offline or as a guest, and fails closed on a malformed GET", async () => {
  mockOffline = true;
  const { rerender } = await render(<AiTraceSharingSection />);
  expect(traceSwitch()).toBeDisabled();
  expect(request).not.toHaveBeenCalled();

  mockOffline = false;
  mockAnonymous = true;
  await rerender(<AiTraceSharingSection />);
  expect(traceSwitch()).toBeDisabled();
  expect(request).not.toHaveBeenCalled();

  request.mockResolvedValueOnce({ shareDiagnostics: true });
  mockAnonymous = false;
  await rerender(<AiTraceSharingSection />);
  expect(screen.getByText("Couldn’t load AI trace sharing.")).toBeOnTheScreen();
  expect(traceSwitch()).toBeDisabled();
  expect(traceSwitch()).not.toBeChecked();
});

test("reconnecting reads the current value without sending an offline toggle", async () => {
  request
    .mockResolvedValueOnce({ shareAiTraces: false })
    .mockResolvedValueOnce({ shareAiTraces: true });

  const { rerender } = await render(<AiTraceSharingSection />);
  mockOffline = true;
  await rerender(<AiTraceSharingSection />);
  expect(traceSwitch()).toBeDisabled();
  await change(true);
  expect(request).toHaveBeenCalledTimes(1);

  mockOffline = false;
  await rerender(<AiTraceSharingSection />);
  expect(traceSwitch()).toBeEnabled();
  expect(traceSwitch()).toBeChecked();
  expect(request.mock.calls.map(([, options]) => options?.method ?? "GET"))
    .toEqual(["GET", "GET"]);
});

test("discards the previous account's in-flight response when the account changes", async () => {
  let loadPrevious!: (value: unknown) => void;
  request
    .mockReturnValueOnce(new Promise((resolve) => { loadPrevious = resolve; }))
    .mockResolvedValueOnce({ shareAiTraces: false });

  const { rerender } = await render(<AiTraceSharingSection />);
  mockViewerId = "account-two";
  await rerender(<AiTraceSharingSection />);
  await act(() => loadPrevious({ shareAiTraces: true }));
  expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(traceSwitch()).toBeEnabled();
  expect(traceSwitch()).not.toBeChecked();
});
