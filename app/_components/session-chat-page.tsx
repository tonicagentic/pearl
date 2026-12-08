"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AssistantChatSurface } from "@/app/_components/assistant-chat";
import { ErrorToast } from "@/app/_components/error-toast";
import {
  CHAT_ROUTE_SYNC_EVENT,
  type ChatRouteSyncDetail,
} from "@/app/_components/agent-chat-events";
import { useChatShell } from "@/app/_components/chat-shell-context";
import {
  clearPendingChatMessage,
  isProvisionalChatId,
  readPendingChatMessage,
  writePendingChatMessage,
} from "@/lib/chat/provisional-chat";
import {
  createClientChat,
  getClientChat,
  markClientChatRead,
} from "@/lib/chat/persistence-client";
import type { ActiveChat } from "@/lib/chat/types";

export function SessionChatPage({
  chatId,
  children,
}: {
  readonly chatId: string;
  readonly children: ReactNode;
}) {
  const { setActiveChatId, setupStatus, touchChat, viewer } = useChatShell();
  const [activeChat, setActiveChat] = useState<ActiveChat | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const currentChatIdRef = useRef(chatId);
  const activeChatRef = useRef<ActiveChat | null>(null);
  const provisionalCreateStartedRef = useRef(new Set<string>());
  const settledPendingMessagesRef = useRef(new Set<string>());
  const isProvisionalChat = isProvisionalChatId(chatId);
  const router = useRouter();
  const toastError = clientError && dismissedError !== clientError ? clientError : null;
  const surfaceReady =
    isProvisionalChat || (activeChat !== null && activeChat.id === chatId);

  useEffect(() => {
    currentChatIdRef.current = chatId;
  }, [chatId]);

  useEffect(() => {
    activeChatRef.current = activeChat;
  }, [activeChat]);

  useEffect(() => {
    // Drop stale chat data when switching threads; keep matching id so a
    // just-applied route sync is not wiped before the surface mounts.
    setActiveChat((current) => (current?.id === chatId ? current : null));
    setPendingUserMessage(null);
    settledPendingMessagesRef.current = new Set();
  }, [chatId]);

  useEffect(() => {
    const restoredPendingMessage = readPendingChatMessage(chatId);

    if (restoredPendingMessage) {
      setPendingUserMessage((current) => current ?? restoredPendingMessage);
      setClientError(null);
    }
  }, [chatId]);

  useEffect(() => {
    if (!isProvisionalChat || !viewer || !setupStatus.appReady) {
      return;
    }

    const pendingMessage = readPendingChatMessage(chatId);

    if (!pendingMessage) {
      setClientError("Message could not be restored. Start a new chat.");
      return;
    }

    setPendingUserMessage((current) => current ?? pendingMessage);

    if (provisionalCreateStartedRef.current.has(chatId)) {
      return;
    }

    provisionalCreateStartedRef.current.add(chatId);
    setClientError(null);

    void (async () => {
      try {
        const created = await createClientChat(setupStatus.storageMode, {
          pendingUserMessage: pendingMessage,
        });

        if (currentChatIdRef.current !== chatId) {
          return;
        }

        writePendingChatMessage(created.id, pendingMessage);
        clearPendingChatMessage(chatId);
        touchChat(created);
        setActiveChatId(created.id);
        router.replace(`/chat/${created.id}`, { scroll: false });
      } catch (error) {
        if (currentChatIdRef.current !== chatId) {
          return;
        }

        clearPendingChatMessage(chatId);
        setPendingUserMessage(null);

        try {
          window.sessionStorage.setItem("eve-chat-draft", pendingMessage);
        } catch {}

        setClientError(error instanceof Error ? error.message : "Failed to start chat.");
        router.replace("/", { scroll: false });
      }
    })();
  }, [
    chatId,
    isProvisionalChat,
    router,
    setActiveChatId,
    setupStatus.appReady,
    setupStatus.storageMode,
    touchChat,
    viewer,
  ]);

  useEffect(() => {
    setActiveChatId(chatId);

    return () => {
      setActiveChatId(null);
    };
  }, [chatId, setActiveChatId]);

  useEffect(() => {
    const applyRouteSync = (detail: ChatRouteSyncDetail) => {
      if (detail.chatId !== chatId) {
        return;
      }
      setActiveChat((current) => {
        if (!detail.activeChat && current?.id === chatId) {
          return current;
        }

        return detail.activeChat;
      });
      setPendingUserMessage((current) => {
        if (detail.activeChat) {
          return getRestorablePendingUserMessage(
            detail.activeChat.pendingUserMessage,
            settledPendingMessagesRef.current,
          );
        }

        return current;
      });
    };
    const target = window as Window & {
      __eveChatRouteSync?: ChatRouteSyncDetail;
    };
    const handleRouteSync = (event: Event) => {
      applyRouteSync((event as CustomEvent<ChatRouteSyncDetail>).detail);
    };

    window.addEventListener(CHAT_ROUTE_SYNC_EVENT, handleRouteSync);
    if (target.__eveChatRouteSync) {
      applyRouteSync(target.__eveChatRouteSync);
    }

    return () => {
      window.removeEventListener(CHAT_ROUTE_SYNC_EVENT, handleRouteSync);
    };
  }, [chatId]);

  useEffect(() => {
    if (!viewer || !setupStatus.appReady || isProvisionalChat) {
      return;
    }

    const abortController = new AbortController();
    let cancelled = false;
    const storageMode = setupStatus.storageMode;

    const applyLoadedChat = (chat: ActiveChat) => {
      setActiveChat(chat);
      const nextPendingUserMessage = getRestorablePendingUserMessage(
        chat.pendingUserMessage,
        settledPendingMessagesRef.current,
      );
      setPendingUserMessage(nextPendingUserMessage);
      if (!nextPendingUserMessage) {
        clearPendingChatMessage(chatId);
      }
      setClientError(null);
      void markClientChatRead(storageMode, chatId).catch(() => {
        // Unread will clear on the next successful open.
      });
    };

    const fetchChat = () => {
      void (async () => {
        try {
          const chat = await getClientChat(storageMode, chatId);
          if (cancelled) return;
          if (!chat) {
            setClientError("Chat not found.");
            return;
          }
          applyLoadedChat(chat);
        } catch (error) {
          if (!cancelled && !abortController.signal.aborted) {
            setClientError(
              error instanceof Error
                ? error.message
                : "Failed to load chat history.",
            );
          }
        }
      })();
    };

    // Database mode: RSC AgentChatRouteSync is authoritative. Skip the client
    // GET unless sync never arrives for this chatId.
    if (storageMode === "database") {
      const syncReady = (): boolean => {
        if (activeChatRef.current?.id === chatId) {
          void markClientChatRead(storageMode, chatId).catch(() => {});
          return true;
        }
        const sync = (
          window as Window & { __eveChatRouteSync?: ChatRouteSyncDetail }
        ).__eveChatRouteSync;
        if (sync?.chatId !== chatId) {
          return false;
        }
        if (sync.activeChat) {
          applyLoadedChat(sync.activeChat);
        } else {
          setClientError("Chat not found.");
        }
        return true;
      };

      if (syncReady()) {
        return () => {
          cancelled = true;
          abortController.abort();
        };
      }

      const onSync = (event: Event) => {
        const detail = (event as CustomEvent<ChatRouteSyncDetail>).detail;
        if (cancelled || detail.chatId !== chatId) return;
        syncReady();
      };
      window.addEventListener(CHAT_ROUTE_SYNC_EVENT, onSync);
      const missTimeout = window.setTimeout(() => {
        if (cancelled || syncReady()) return;
        fetchChat();
      }, 2500);

      return () => {
        cancelled = true;
        abortController.abort();
        window.removeEventListener(CHAT_ROUTE_SYNC_EVENT, onSync);
        window.clearTimeout(missTimeout);
      };
    }

    fetchChat();
    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [
    chatId,
    isProvisionalChat,
    setupStatus.appReady,
    setupStatus.storageMode,
    viewer,
  ]);

  useEffect(() => {
    setDismissedError(null);
  }, [clientError]);

  const handlePendingUserMessageSettled = useCallback((message?: string) => {
    clearPendingChatMessage(chatId);

    if (message) {
      settledPendingMessagesRef.current.add(message);
    }

    setPendingUserMessage((current) =>
      !message || current === message ? null : current,
    );
  }, [chatId]);

  const handleActiveChatUpdated = useCallback((nextActiveChat: ActiveChat) => {
    setActiveChat(nextActiveChat);
    setPendingUserMessage(
      getRestorablePendingUserMessage(
        nextActiveChat.pendingUserMessage,
        settledPendingMessagesRef.current,
      ),
    );
  }, []);

  // One mount per chatId once history is ready — avoid unresolved→loaded
  // remounts that re-init useEveAgentRuntime.
  const surfaceKey = isProvisionalChat ? `${chatId}:provisional` : chatId;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {toastError ? (
        <ErrorToast
          message={toastError}
          onDismiss={() => setDismissedError(toastError)}
        />
      ) : null}

      {surfaceReady ? (
        <AssistantChatSurface
          activeChat={activeChat}
          chatId={isProvisionalChat ? null : chatId}
          key={surfaceKey}
          pendingUserMessage={pendingUserMessage}
          onActiveChatUpdated={handleActiveChatUpdated}
          onPendingUserMessageSettled={handlePendingUserMessageSettled}
        />
      ) : (
        <div className="bg-background flex min-h-0 flex-1 flex-col" />
      )}

      <div className="hidden" aria-hidden>
        {children}
      </div>
    </div>
  );
}

function getRestorablePendingUserMessage(
  pendingUserMessage: string | null | undefined,
  settledMessages: ReadonlySet<string>,
) {
  if (!pendingUserMessage || settledMessages.has(pendingUserMessage)) {
    return null;
  }

  return pendingUserMessage;
}
