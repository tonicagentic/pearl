import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import { AccountPersonalProfile } from "@/components/settings/account-personal-profile";
import { QuotesScreen } from "@/components/settings/quotes-screen";
import type { SettingsHeaderAction } from "@/components/settings/settings-modal-chrome";
import { takePendingQuoteScroll } from "@/src/pending-quote-scroll";
import { queryKeys } from "@/src/query-client";
import type { QuoteDto } from "@/src/quotes-client";

const mockRecords = new Map<string, unknown>();
const mockSelectChat = jest.fn();
const mockSetHeaderAction = jest.fn<void, [SettingsHeaderAction | null]>();
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), dismissTo: jest.fn() },
  useFocusEffect: jest.requireActual("react").useEffect,
}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: jest.requireActual("react-native").View }));
jest.mock("uniwind", () => ({ useCSSVariable: () => "#111111" }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/offline-banner", () => ({ OfflineBanner: () => null }));
jest.mock("@/components/settings/settings-modal-chrome", () => ({
  useSettingsModalChrome: () => ({ setHeaderAction: mockSetHeaderAction }),
}));
jest.mock("@/components/settings/birthday-picker", () => ({ BirthdayPicker: () => null }));
jest.mock("@/components/settings/settings-edit-sheet", () => ({
  SettingsEditSheet: ({ open, children, footer }: {
    open: boolean; children: React.ReactNode; footer: React.ReactNode;
  }) => open ? <>{children}{footer}</> : null,
}));
jest.mock("@/src/chat-context", () => ({ useActiveChatActions: () => ({ selectChat: mockSelectChat }) }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: true }) }));
jest.mock("@/src/navigation-theme", () => ({ usePearlHairlineBorder: () => "#111111" }));
jest.mock("@/src/offline/settings", () => ({ memories: { read: async () => ({ entries: [] }) } }));
jest.mock("@/src/offline/query-cache", () => ({}));
jest.mock("@/src/http", () => ({}));
jest.mock("@/src/offline/store", () => ({
  currentStore: () => mockRecords,
  hasStore: () => true,
  getLocal: (key: string) => mockRecords.get(key),
  listLocal: (prefix: string) => [...mockRecords].filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => ({ key, value })),
  putLocal: (key: string, value: unknown) => mockRecords.set(key, value),
  removeLocal: (key: string) => mockRecords.delete(key),
  transaction: (fn: () => unknown) => fn(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => `test-${mockRecords.size}` }));

const source: QuoteDto = {
  id: "q", text: "A saved passage", chatId: "c", chatTitle: "Flight plans",
  messageId: "m", createdAt: "2026-01-01",
};
const manual: QuoteDto = {
  id: "new", text: "Independent quote", chatId: null, chatTitle: null,
  messageId: null, createdAt: "2026-01-02",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRecords.clear();
  mockRecords.set("quote:q", source);
  mockRecords.set("quote:new", manual);
  onlineManager.setOnline(false);
});
afterEach(() => onlineManager.setOnline(true));

async function mount(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
  return client;
}

test("the profile links Quotes next to Preferences with an independent saved count", async () => {
  const editor = { query: { data: null } } as React.ComponentProps<typeof AccountPersonalProfile>["editor"];
  await mount(<AccountPersonalProfile editor={editor} />);
  await screen.findByText("2 saved");
  await fireEvent.press(screen.getByText("Preferences"));
  expect(router.push).toHaveBeenCalledWith("/settings/memory");
  await fireEvent.press(screen.getByText("Quotes"));
  expect(router.push).toHaveBeenCalledWith("/settings/quotes");
});

test("an item link pins its quote, searches text and chat title, and jumps to its message", async () => {
  mockSelectChat.mockResolvedValue(true);
  const client = await mount(<QuotesScreen initialItem="q" />);
  await screen.findByText(source.text);
  expect(screen.getAllByText(/^(A saved passage|Independent quote)$/)[0]).toHaveTextContent(source.text);
  expect(client.getQueryData(queryKeys.quotes)).toEqual([manual, source]);
  const search = screen.getByLabelText("Search quotes");
  await fireEvent.changeText(search, " INDEPENDENT ");
  expect(screen.queryByText(source.text)).toBeNull();
  await fireEvent.changeText(search, "flight");
  expect(screen.queryByText(manual.text)).toBeNull();
  await fireEvent.press(screen.getByText(source.text));
  expect(mockSelectChat).toHaveBeenCalledWith("c");
  expect(router.dismissTo).toHaveBeenCalledWith("/(drawer)/(tabs)/(home)");
  expect(takePendingQuoteScroll("c")).toBe("m");
  expect(takePendingQuoteScroll("c")).toBeNull();
});

test("an unavailable source chat leaves the list open without a stale scroll target", async () => {
  mockSelectChat.mockResolvedValue(false);
  await mount(<QuotesScreen />);
  await fireEvent.press(await screen.findByText(source.text));
  await screen.findByText("This chat isn’t saved on this device.");
  expect(router.dismissTo).not.toHaveBeenCalled();
  expect(takePendingQuoteScroll("c")).toBeNull();
});

test("offline create, edit and confirmed delete update the list and message highlights", async () => {
  const client = await mount(<QuotesScreen initialItem="q" />);
  await screen.findByText(source.text);
  const action = mockSetHeaderAction.mock.calls[0][0]!;
  expect(action.accessibilityLabel).toBe("New quote");
  await act(() => action.onPress());
  await fireEvent.changeText(screen.getByLabelText("Quote text"), "New idea");
  await fireEvent.press(screen.getByText("Save"));
  await screen.findByText("New idea");
  await fireEvent.press(screen.getAllByLabelText("Quote options")[0]);
  await fireEvent.changeText(screen.getByLabelText("Quote text"), "Edited passage");
  await fireEvent.press(screen.getByText("Save"));
  await screen.findByText("Edited passage");
  const highlights = queryKeys.quotesForChat("c");
  expect(client.getQueryData(highlights)).toEqual([{ ...source, text: "Edited passage" }]);
  await fireEvent.press(screen.getAllByLabelText("Quote options")[0]);
  await fireEvent.press(screen.getByText("Delete quote"));
  expect(mockRecords.has("quote:q")).toBe(true);
  await fireEvent.press(screen.getByText("Delete"));
  await waitFor(() => expect(screen.queryByText("Edited passage")).toBeNull());
  expect(client.getQueryData(highlights)).toEqual([]);
  expect(mockRecords.has("quote:q")).toBe(false);
});
