"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AssistantChatSurface } from "@/app/_components/assistant-chat";
import { ErrorToast } from "@/app/_components/error-toast";
import { useChatShell } from "@/app/_components/chat-shell-context";

export function HomeChatPage() {
  const searchParams = useSearchParams();
  const { setActiveChatId } = useChatShell();
  const [clientError, setClientError] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(
    null,
  );
  const toastError =
    clientError && dismissedError !== clientError ? clientError : null;

  useEffect(() => {
    setActiveChatId(null);
  }, [setActiveChatId]);

  useEffect(() => {
    const q = searchParams.get("q")?.trim() ?? "";
    if (!q) return;
    setPendingUserMessage(q);
  }, [searchParams]);

  const handleChatCreated = useCallback((chatId: string) => {
    // Keep the surface mounted (the runtime owns the in-flight turn) while the
    // URL moves to the durable chat route.
    window.history.replaceState(null, "", `/chat/${chatId}`);
  }, []);

  const handlePendingSettled = useCallback(() => {
    setPendingUserMessage(null);
    // Consume the launch instruction before submission without navigating
    // away from (or remounting) the writer that owns this turn.
    const url = new URL(window.location.href);
    if (!url.searchParams.has("q")) return;
    url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  }, []);

  const handleDraftApplied = useCallback(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("draft")) return;
    url.searchParams.delete("draft");
    window.history.replaceState(null, "", url);
  }, []);

  const threadKind = searchParams.get("kind") === "job" ? "job" : "chat";
  const composerDraft = searchParams.get("draft")?.trim() || null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {toastError ? (
        <ErrorToast
          message={toastError}
          onDismiss={() => setDismissedError(toastError)}
        />
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">
        <AssistantChatSurface
          activeChat={null}
          chatId={null}
          composerDraft={composerDraft}
          pendingUserMessage={pendingUserMessage}
          threadKind={threadKind}
          onComposerDraftApplied={handleDraftApplied}
          onPendingUserMessageSettled={handlePendingSettled}
          onChatCreated={handleChatCreated}
        />
      </div>
    </div>
  );
}
