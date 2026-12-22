import { useCallback } from "react";
import { useAui, useAuiState } from "@assistant-ui/react-native";

import { NewChatWelcome } from "@/components/home/home-new-chat-welcome";
import { nativeTabOverlayClearance } from "@/components/navigation/native-tab-layout";

function usePrefillEmptyStatePrompt(): (prompt: string) => void {
  const aui = useAui();
  return useCallback(
    (prompt: string) => {
      aui.composer.setText(prompt);
    },
    [aui],
  );
}

/** Chat empty state inside the thread. Hubs live beside the thread. */
export function ChatEmptyOverview() {
  const prefillPrompt = usePrefillEmptyStatePrompt();
  const composerText = useAuiState((s) => s.composer.text);
  // Composer (~72–88) plus native-tab clearance.
  return (
    <NewChatWelcome
      bottomInset={nativeTabOverlayClearance() + 88}
      composerHasText={composerText.trim().length > 0}
      onPrefillPrompt={prefillPrompt}
    />
  );
}
