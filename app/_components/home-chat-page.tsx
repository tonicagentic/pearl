"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AssistantChatSurface } from "@/app/_components/assistant-chat";
import { ErrorToast } from "@/app/_components/error-toast";
import { useChatShell } from "@/app/_components/chat-shell-context";

export function HomeChatPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { setActiveChatId } = useChatShell();
  const [clientError, setClientError] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(
    null,
  );
  const [createdChatId, setCreatedChatId] = useState<string | null>(null);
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

  const replaceWithoutSearchParams = useCallback((keys: readonly string[]) => {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of keys) {
      if (!url.searchParams.has(key)) continue;
      url.searchParams.delete(key);
      changed = true;
    }
    if (!changed) return;
    const nextSearch = url.searchParams.toString();
    router.replace(nextSearch ? `${pathname}?${nextSearch}` : pathname, {
      scroll: false,
    });
  }, [pathname, router]);

  const handleChatCreated = useCallback((chatId: string) => {
    // Keep the runtime mounted while the first turn is in-flight, then
    // promote to the durable route after persistence settles.
    setCreatedChatId(chatId);
  }, []);

  const handlePendingSettled = useCallback(() => {
    setPendingUserMessage(null);
    if (createdChatId) {
      setCreatedChatId(null);
      router.replace(`/chat/${createdChatId}`, { scroll: false });
      return;
    }
    // Consume launch instructions without desynchronizing router state.
    replaceWithoutSearchParams(["q"]);
  }, [createdChatId, replaceWithoutSearchParams, router]);

  const handleDraftApplied = useCallback(() => {
    replaceWithoutSearchParams(["draft"]);
  }, [replaceWithoutSearchParams]);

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
          onComposerDraftApplied={handleDraftApplied}
          onPendingUserMessageSettled={handlePendingSettled}
          onChatCreated={handleChatCreated}
        />
      </div>
    </div>
  );
}
