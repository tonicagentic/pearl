import { Platform } from "react-native";
import { router } from "expo-router";

import { ChatHistoryContent } from "@/components/history/chat-history-content";
import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { isJobListItem } from "@/src/chat/chat-presentation";
import { useStackSearch } from "@/src/use-stack-search";

/** Full chat history list (former home Recents). */
export function ChatHistoryScreen() {
  const search = useStackSearch();
  return (
    <ScreenChrome
      title="History"
      leading="drawer"
      search={{
        placeholder: "Search history",
        iosOnly: true,
        hideWhenScrolling: true,
        autoCapitalize: "none",
        onChangeText: search.onChangeText,
        onCancelButtonPress: search.onCancelButtonPress,
      }}
    >
      <ChatHistoryContent
        onOpenChat={(_chatId, chat) => {
          if (!chat || !isJobListItem(chat)) {
            router.navigate("/");
            return;
          }
          router.push(
            { pathname: "/chat", params: { mode: "job" } },
            { withAnchor: true },
          );
        }}
        search={search}
        showInlineSearch={Platform.OS !== "ios"}
        contentBottomInset={HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE}
      />
    </ScreenChrome>
  );
}
