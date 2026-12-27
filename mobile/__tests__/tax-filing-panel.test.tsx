import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { TaxFilingPanel } from "@/components/finances/tax-filing-panel";
import { shareWorkpapers, uploadDocument } from "@/src/finance-tax-documents";

const mockFetch = jest.fn();
const mockShare = jest.fn();
const mockPick = jest.fn();
const mockDelete = jest.fn();
const mockWrite = jest.fn();
const onChange = jest.fn();
jest.mock("@/components/ui/platform-sheet", () => jest.requireActual("./helpers/platform-sheet"));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#111111" }));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: false }) }));
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "https://test.invalid", getAuthCookie: () => "fake" }));
jest.mock("@/src/session-store", () => ({ sessionInvalid: jest.fn() }));
jest.mock("expo/fetch", () => ({ fetch: (...args: unknown[]) => mockFetch(...args) }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "test-id" }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: async () => true, shareAsync: (...args: unknown[]) => mockShare(...args) }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: () => mockPick() }));
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache" } },
  File: class {
    uri = "file:///cache/test.pdf";
    exists = true;
    size = 120;
    arrayBuffer = async () => new Uint8Array([1, 2]).buffer;
    write = (s: string) => mockWrite(s);
    delete = () => mockDelete();
  },
}));

const sale = { id: "line", target: "capital_gain", label: "Sale", status: "pending", term: "short", proceeds: 250, basis: null };
const doc = { year: 2025, revision: 4, id: "doc", formKind: "1099_b", entityId: "me", payerName: "Broker", status: "ready", withholding: [], lines: [sale] };
const json = (payload: object) => ({ ok: true, json: async () => payload });

async function mount(document = doc) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockFetch.mockImplementation(async (_path, options) => options.method === "GET"
    ? json({ year: 2025, documents: [document], checklist: ["Check deductions"], entities: [{ id: "me", name: "Home" }] })
    : json({ ok: true }));
  await render(<QueryClientProvider client={client}><TaxFilingPanel year={2025} onChange={onChange} /></QueryClientProvider>);
  await screen.findByText(/Check deductions/);
}

beforeEach(() => { jest.resetAllMocks(); });
afterEach(() => { jest.restoreAllMocks(); });

test("posting is unavailable without review and a missing basis is never silently zero", async () => {
  await mount();
  expect(screen.queryByText(/Add 1 accepted/)).toBeNull();
  await fireEvent.press(screen.getByText("Review"));
  await fireEvent.press(screen.getByText("Save and accept"));
  await screen.findByText(/Enter each amount/);
  expect(mockFetch).toHaveBeenCalledTimes(1);
  await fireEvent.changeText(screen.getByLabelText("Verified cost basis"), "175.09");
  await fireEvent.press(screen.getByText("Save and accept"));
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(mockFetch.mock.calls[1][1].method).toBe("PATCH");
  expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toMatchObject({
    year: 2025, revision: 4, status: "accepted", lineId: "line", basis: 175.09, term: "short",
  });
});

test("commit requires explicit posting to the shown entity and year", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await mount({ ...doc, lines: [{ ...sale, status: "accepted" }] });
  await fireEvent.press(screen.getByText("Add 1 accepted box to 2025"));
  expect(alert.mock.calls[0][0]).toContain("Home · 2025");
  expect(mockFetch).toHaveBeenCalledTimes(1);
  await act(async () => alert.mock.calls[0][2]?.[1].onPress?.());
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(mockFetch.mock.calls[1][0]).toMatch(/doc\/commit$/);
  expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toMatchObject({ year: 2025, revision: 4, entityId: "me" });
});

test("export remains private until confirmed, and its cache file is removed on share failure", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await mount();
  await fireEvent.press(screen.getByText("Share private workpapers"));
  expect(alert).toHaveBeenCalled();
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockShare).not.toHaveBeenCalled();
  mockFetch.mockResolvedValueOnce({ ok: true, headers: { get: () => "text/markdown" }, text: async () => "Workpapers" });
  mockShare.mockRejectedValueOnce(new Error("Sharing failed"));
  await expect(shareWorkpapers(2025)).rejects.toThrow("Sharing failed");
  expect(mockWrite).toHaveBeenCalledWith("Workpapers");
  expect(mockDelete).toHaveBeenCalledTimes(1);
});

test("picker cancellation does not upload; transport failure removes the private cache copy", async () => {
  mockPick.mockResolvedValueOnce({ canceled: true });
  expect(await uploadDocument(2025, "me")).toBeNull();
  expect(mockFetch).not.toHaveBeenCalled();
  mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ name: "tax.pdf", uri: "file:///cache/test.pdf" }] });
  mockFetch.mockRejectedValueOnce(new Error("Offline"));
  await expect(uploadDocument(2025, "me")).rejects.toThrow("Offline");
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockFetch.mock.calls[0][1].headers).toEqual({ authorization: "Bearer fake" });
});
