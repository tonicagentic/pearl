import { render } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { ThreadComponentsContext } from "@/components/assistant-ui/elements/thread-components-context";
import { NewChatWelcome } from "@/components/home/home-new-chat-welcome";
import { isPearlChat } from "@/lib/chat/pearl-phase";

jest.mock("@/components/pearl-character/pearl-character", () => ({
  PearlCharacter: ({ interactive }: { interactive?: boolean }) => {
    const { View } = jest.requireActual("react-native");
    return <View testID={interactive ? "welcome-pearl" : "compact-pearl"} />;
  },
}));
jest.mock("@/components/home/suggestion-deck", () => ({
  SuggestionDeck: ({ header }: { header: ReactNode }) => header,
}));
jest.mock("@/components/ui/text", () => ({ Text: jest.requireActual("react-native").Text }));
jest.mock("@/components/shell/boot-entrance", () => ({ useBootEntrance: () => false }));
jest.mock("@/src/auth", () => ({ useAuth: () => ({ viewerName: "Sam" }) }));
jest.mock("@/src/onboarding", () => ({ useOnboarding: () => ({ state: { focusIds: [] } }) }));
jest.mock("@/src/posthog", () => ({}));
jest.mock("@/src/use-stable-header-height", () => ({ useStableHeaderHeight: () => 44 }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));

test("new chat keeps the greeting but only shows an interactive Pearl for built-in chat", async () => {
  const welcome = (showPearl: boolean) => (
    <ThreadComponentsContext.Provider value={{ showPearl }}>
      <NewChatWelcome />
    </ThreadComponentsContext.Provider>
  );
  const screen = await render(welcome(isPearlChat(null, null)));
  expect(screen.getByText(/, Sam$/)).toBeVisible();
  expect(screen.getByTestId("welcome-pearl")).toBeVisible();
  expect(screen.queryByTestId("compact-pearl")).toBeNull();
  for (const showPearl of [isPearlChat({ id: "custom" }, null), isPearlChat(null, "remote")]) {
    await screen.rerender(welcome(showPearl));
    expect(screen.getByText(/, Sam$/)).toBeVisible();
    expect(screen.queryByTestId("welcome-pearl")).toBeNull();
  }
});
