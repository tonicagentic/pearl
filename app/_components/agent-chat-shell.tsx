"use client";

import { DrawerMenuIcon, PanelLeftIcon } from "@/components/ui/icons";
import { useRouter, useServerInsertedHTML } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  Suspense,
  type ReactNode,
} from "react";
import {
  CHAT_BOOTSTRAP_SYNC_EVENT,
  type ChatBootstrapSyncDetail,
} from "@/app/_components/agent-chat-events";
import {
  ChatShellProvider,
  SidebarOpenProvider,
} from "@/app/_components/chat-shell-context";
import { AuthDisplayLoggedOut } from "@/components/auth/auth-display";
import { SignInModal } from "@/components/auth/sign-in-modal";
import { ChatSidebar } from "@/components/chat/sidebar";
import { Button } from "@/components/ui/button";
import {
  parseSidebarOpen,
  serializeSidebarOpen,
  SIDEBAR_COOKIE_MAX_AGE,
  SIDEBAR_COOKIE_NAME,
} from "@/lib/chat/sidebar-state";
import {
  deleteClientChat,
  listClientChats,
} from "@/lib/chat/persistence-client";
import type {
  ChatListItem,
  SetupStatus,
  Viewer,
} from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const CHAT_LIST_FALLBACK_VISIBLE_MS = 8_000;
const CHAT_LIST_FALLBACK_HIDDEN_MS = 30_000;
const CHAT_LIST_SSE_RECONNECT_MS = 2_000;

export function AgentChatShell({
  children,
  initialChats,
  initialNextCursor,
  setupStatus,
  viewer,
}: {
  readonly children: ReactNode;
  readonly initialChats: readonly ChatListItem[];
  readonly initialNextCursor: string | null;
  readonly setupStatus: SetupStatus;
  readonly viewer: Viewer | null;
}) {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [history, setHistory] = useState<ChatListItem[]>([...initialChats]);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [draftBeforeSignIn, setDraftBeforeSignIn] = useState("");
  const [signInCallbackPath, setSignInCallbackPath] = useState("/");
  const [viewerState, setViewerState] = useState(viewer);
  const [setupStatusState, setSetupStatusState] = useState(setupStatus);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [sseSupported, setSseSupported] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const cursorRef = useRef(initialNextCursor);
  const activeChatIdRef = useRef(activeChatId);
  const loadingMoreRef = useRef(false);
  const sseConnectedRef = useRef(false);
  const setupReady = setupStatusState.appReady;
  const router = useRouter();

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    cursorRef.current = nextCursor;
  }, [nextCursor]);

  useEffect(() => {
    loadingMoreRef.current = loadingMore;
  }, [loadingMore]);

  useEffect(() => {
    sseConnectedRef.current = sseConnected;
  }, [sseConnected]);

  useEffect(() => {
    setSseSupported(typeof window !== "undefined" && "EventSource" in window);
  }, []);

  useLayoutEffect(() => {
    const saved = readSidebarCookie();

    if (saved !== null) {
      setDesktopSidebarOpen(saved);
      setSidebarDocumentHint(saved);
    }
  }, []);

  const requestSignIn = useCallback((draft?: string) => {
    setDraftBeforeSignIn(draft?.trim() ?? "");
    setSignInCallbackPath(window.location.pathname || "/");
    setAuthDialogOpen(true);
  }, []);

  const setDesktopSidebarOpenPersisted = useCallback((open: boolean) => {
    setDesktopSidebarOpen(open);
    setSidebarDocumentHint(open);
    document.cookie = `${SIDEBAR_COOKIE_NAME}=${serializeSidebarOpen(open)}; Path=/; Max-Age=${SIDEBAR_COOKIE_MAX_AGE}; SameSite=Lax`;
  }, []);

  const touchChat = useCallback((chat: ChatListItem) => {
    setHistory((items) => {
      const current = items.find((item) => item.id === chat.id);
      const presence =
        chat.presence ?? current?.presence ?? "idle";

      return [
        {
          id: chat.id,
          title: chat.title || current?.title || "New chat",
          updatedAt: chat.updatedAt,
          waitingForInput:
            chat.waitingForInput ??
            current?.waitingForInput ??
            presence === "waiting",
          presence,
        },
        ...items.filter((item) => item.id !== chat.id),
      ];
    });
  }, []);

  const updateChatTitle = useCallback((chatId: string, title: string) => {
    setHistory((items) =>
      items.map((item) =>
        item.id === chatId
          ? {
              ...item,
              title,
              waitingForInput: item.waitingForInput,
              presence: item.presence,
            }
          : item,
      ),
    );
  }, []);

  const removeChat = useCallback((chatId: string) => {
    setHistory((items) => items.filter((item) => item.id !== chatId));
  }, []);

  const startNewChat = useCallback(() => {
    activeChatIdRef.current = null;
    setActiveChatId(null);
    setMobileSidebarOpen(false);
    router.push("/", { scroll: false });
  }, [router]);

  const handleSidebarNavigate = useCallback((chatId?: string | null) => {
    setMobileSidebarOpen(false);

    if (chatId !== undefined) {
      activeChatIdRef.current = chatId;
      setActiveChatId(chatId);
    }
  }, []);

  const handleDeleteChat = useCallback(
    async (chatId: string) => {
      try {
        await deleteClientChat(setupStatusState.storageMode, chatId);
        removeChat(chatId);

        if (activeChatIdRef.current === chatId) {
          startNewChat();
        }
      } catch {
        // Deleting a sidebar item is best-effort. Active chat persistence
        // errors are shown by the chat surface where the user is working.
      }
    },
    [removeChat, setupStatusState.storageMode, startNewChat],
  );

  const loadMoreChats = useCallback(async () => {
    const cursor = cursorRef.current;

    if (!cursor || loadingMore || setupStatusState.storageMode !== "database") {
      return;
    }

    setLoadingMore(true);

    try {
      const response = await fetch(`/api/chats?cursor=${encodeURIComponent(cursor)}`);

      if (!response.ok) {
        return;
      }

      const data = (await response.json()) as {
        readonly chats?: readonly ChatListItem[];
        readonly nextCursor?: string | null;
      };
      const incoming = data.chats ?? [];

      setHistory((items) => {
        const existing = new Set(items.map((item) => item.id));
        const fresh = incoming.filter((item) => !existing.has(item.id));

        return [...items, ...fresh];
      });
      setNextCursor(data.nextCursor ?? null);
    } catch {
      // Ignore network hiccups; the observer/button can retry.
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, setupStatusState.storageMode]);

  const setBootstrapData = useCallback(
    ({
      chats,
      nextCursor: incomingNextCursor,
      setupStatus: incomingSetupStatus,
      viewer: incomingViewer,
    }: ChatBootstrapSyncDetail) => {
      setSetupStatusState(incomingSetupStatus);
      setViewerState(incomingViewer);
      const usesBrowserStorage = incomingSetupStatus.storageMode === "browser";
      const nextChats =
        incomingViewer && usesBrowserStorage
          ? listClientChats(incomingSetupStatus.storageMode)
          : chats;

      setHistory((items) => (incomingViewer ? mergeChatHistory(nextChats, items) : []));
      setNextCursor(usesBrowserStorage ? null : incomingNextCursor);
      setHistoryLoading(false);
      cursorRef.current = usesBrowserStorage ? null : incomingNextCursor;
    },
    [],
  );

  useEffect(() => {
    const target = window as Window & {
      __eveChatBootstrapSync?: ChatBootstrapSyncDetail;
    };
    const handleBootstrapSync = (event: Event) => {
      setBootstrapData((event as CustomEvent<ChatBootstrapSyncDetail>).detail);
    };

    window.addEventListener(CHAT_BOOTSTRAP_SYNC_EVENT, handleBootstrapSync);
    if (target.__eveChatBootstrapSync) {
      setBootstrapData(target.__eveChatBootstrapSync);
    }

    return () => {
      window.removeEventListener(CHAT_BOOTSTRAP_SYNC_EVENT, handleBootstrapSync);
    };
  }, [setBootstrapData]);

  useEffect(() => {
    if (
      !viewerState ||
      !setupStatusState.appReady ||
      setupStatusState.storageMode !== "database" ||
      !sseSupported
    ) {
      setSseConnected(false);
      return;
    }

    let closed = false;
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const clearReconnect = () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
    };

    const connect = () => {
      if (closed) return;
      setSseConnected(false);
      source?.close();
      source = new EventSource("/api/chats/stream");

      source.addEventListener("open", () => {
        if (closed) return;
        setSseConnected(true);
      });

      source.addEventListener("chats", (event) => {
        if (closed) return;
        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as {
            readonly chats?: readonly ChatListItem[];
          };
          const incoming = payload.chats ?? [];
          setHistory((items) => mergePolledChats(items, incoming));
        } catch {
          // Ignore malformed frames; the next event will recover state.
        }
      });

      source.addEventListener("error", () => {
        if (closed) return;
        setSseConnected(false);
        source?.close();
        source = null;
        clearReconnect();
        reconnectTimer = setTimeout(connect, CHAT_LIST_SSE_RECONNECT_MS);
      });
    };

    connect();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (sseConnectedRef.current) return;
      clearReconnect();
      reconnectTimer = setTimeout(connect, 150);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      closed = true;
      setSseConnected(false);
      document.removeEventListener("visibilitychange", onVisible);
      clearReconnect();
      source?.close();
      source = null;
    };
  }, [
    sseSupported,
    setupStatusState.appReady,
    setupStatusState.storageMode,
    viewerState,
  ]);

  useEffect(() => {
    if (
      !viewerState ||
      !setupStatusState.appReady ||
      setupStatusState.storageMode !== "database" ||
      (sseSupported && sseConnected)
    ) {
      return;
    }

    let cancelled = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = (delayMs: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void tick();
      }, delayMs);
    };

    const nextDelay = () =>
      document.visibilityState === "visible"
        ? CHAT_LIST_FALLBACK_VISIBLE_MS
        : CHAT_LIST_FALLBACK_HIDDEN_MS;

    const tick = async () => {
      if (cancelled || inFlight || loadingMoreRef.current) {
        schedule(nextDelay());
        return;
      }
      inFlight = true;
      try {
        const response = await fetch("/api/chats", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as {
          readonly chats?: readonly ChatListItem[];
        };
        const incoming = data.chats ?? [];
        setHistory((items) => mergePolledChats(items, incoming));
      } catch {
        // Keep the current sidebar; next poll retries automatically.
      } finally {
        inFlight = false;
        schedule(nextDelay());
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        schedule(250);
      }
    };
    const onFocus = () => schedule(250);

    schedule(1_500);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [
    setupStatusState.appReady,
    setupStatusState.storageMode,
    sseConnected,
    sseSupported,
    viewerState,
  ]);

  const contextValue = useMemo(
    () => ({
      activeChatId,
      deleteChat: handleDeleteChat,
      removeChat,
      requestSignIn,
      setActiveChatId,
      setupStatus: setupStatusState,
      touchChat,
      updateChatTitle,
      viewer: viewerState,
    }),
    [
      activeChatId,
      handleDeleteChat,
      removeChat,
      requestSignIn,
      setupStatusState,
      touchChat,
      updateChatTitle,
      viewerState,
    ],
  );

  const sidebarOpenValue = useMemo(
    () => ({
      desktopSidebarOpen,
      setDesktopSidebarOpen: setDesktopSidebarOpenPersisted,
    }),
    [desktopSidebarOpen, setDesktopSidebarOpenPersisted],
  );

  const sidebar = (
    // usePathname() inside ChatSidebar is a dynamic API: under
    // cacheComponents it must sit behind a Suspense boundary or prerendering
    // the static shell fails. The fallback keeps the desktop pane's width so
    // the shell doesn't shift when the sidebar streams in.
    <Suspense fallback={<SidebarShellFallback className="w-64 border-r-0" />}>
      <ChatSidebar
        activeChatId={activeChatId}
        // Border lives on the desktop pane wrapper so it collapses cleanly.
        className="border-r-0"
        chats={history}
        hasMoreChats={Boolean(nextCursor)}
        isLoadingChats={historyLoading}
        isLoadingMore={loadingMore}
        onDeleteChat={handleDeleteChat}
        onLoadMoreChats={loadMoreChats}
        onNavigate={handleSidebarNavigate}
        onNewChat={startNewChat}
        onSignIn={() => requestSignIn()}
        setupStatus={setupStatusState}
        viewer={viewerState}
      />
    </Suspense>
  );
  const loggedOutAuthActions = historyLoading ? (
    <AuthDisplayLoggedOut>
      <AuthTopActions
        authMode={setupStatusState.authMode}
        onSignIn={() => requestSignIn()}
      />
    </AuthDisplayLoggedOut>
  ) : (
    <AuthTopActions
      authMode={setupStatusState.authMode}
      onSignIn={() => requestSignIn()}
    />
  );
  const topRightActions = (
    <div className="pointer-events-auto mt-1 flex min-w-0 items-center justify-end gap-1.5">
      {viewerState ? null : loggedOutAuthActions}
    </div>
  );

  return (
    <ChatShellProvider value={contextValue}>
      <SidebarOpenProvider value={sidebarOpenValue}>
        <SidebarCookieScript />
        <div className="flex h-dvh overflow-hidden bg-background text-foreground">
          <div
            data-desktop-sidebar
            data-state={desktopSidebarOpen ? "open" : "closed"}
            className={cn(
              // Closed uses `hidden` (not w-0): flex min-size + the aside's
              // border-r otherwise leave a hairline that collides with the
              // main-pane open control.
              "shrink-0 overflow-hidden",
              desktopSidebarOpen
                ? "hidden w-64 border-r border-border md:block"
                : "hidden",
            )}
          >
            {sidebar}
          </div>

          <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex h-[var(--chat-chrome-height)] items-center justify-between px-2 md:px-3">
              <div className="pointer-events-auto flex items-center gap-1">
                <Button
                  aria-label="Open sidebar"
                  className="md:hidden"
                  onClick={() => setMobileSidebarOpen(true)}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <DrawerMenuIcon className="size-4" />
                </Button>
                {/* Nav sidebar toggle stays on the left; canvas panel toggle
                    lives in the chat chrome on the right. */}
                <Button
                  aria-label={
                    desktopSidebarOpen ? "Close sidebar" : "Open sidebar"
                  }
                  className="hidden md:inline-flex"
                  onClick={() =>
                    setDesktopSidebarOpenPersisted(!desktopSidebarOpen)
                  }
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <PanelLeftIcon className="size-4" />
                </Button>
              </div>
              {topRightActions}
            </div>

            {children}
          </main>

          <div
            className={cn(
              "fixed inset-0 z-40 bg-foreground/50 transition-opacity md:hidden",
              mobileSidebarOpen
                ? "pointer-events-auto opacity-100"
                : "pointer-events-none opacity-0",
            )}
            onClick={() => setMobileSidebarOpen(false)}
          />
          {/* Keep one mobile drawer mounted — show/hide instead of remounting
              ChatSidebar + Suspense on every open. */}
          <div
            className={cn(
              "fixed inset-y-0 left-0 z-50 transition-transform duration-200 ease-out md:hidden",
              mobileSidebarOpen ? "translate-x-0" : "-translate-x-full",
            )}
            inert={!mobileSidebarOpen ? true : undefined}
          >
            <Suspense
              fallback={
                <SidebarShellFallback className="w-[84vw] max-w-80 border-r" />
              }
            >
              <ChatSidebar
                activeChatId={activeChatId}
                chats={history}
                className="w-[84vw] max-w-80"
                hasMoreChats={Boolean(nextCursor)}
                isLoadingChats={historyLoading}
                isLoadingMore={loadingMore}
                onDeleteChat={handleDeleteChat}
                onLoadMoreChats={loadMoreChats}
                onNavigate={handleSidebarNavigate}
                onNewChat={startNewChat}
                onSignIn={() => requestSignIn()}
                setupStatus={setupStatusState}
                viewer={viewerState}
              />
            </Suspense>
          </div>

          <SignInModal
            authMode={setupStatusState.authMode}
            callbackPath={signInCallbackPath}
            disabled={!setupReady}
            onBeforeSignIn={() => {
              if (draftBeforeSignIn) {
                window.sessionStorage.setItem(
                  "eve-chat-draft",
                  draftBeforeSignIn,
                );
              }
            }}
            onOpenChange={setAuthDialogOpen}
            open={authDialogOpen}
          />
        </div>
      </SidebarOpenProvider>
    </ChatShellProvider>
  );
}

function SidebarShellFallback({ className }: { readonly className?: string }) {
  return (
    <aside
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-border bg-background",
        className,
      )}
    />
  );
}

/** Pre-hydration sidebar cookie hint — injected via SSR stream, not as a
 *  client-rendered `<script>` (React 19 warns on those and never runs them). */
function SidebarCookieScript() {
  const source = `try{var match=document.cookie.match(/(?:^|; )${SIDEBAR_COOKIE_NAME}=([^;]*)/);var value=match?decodeURIComponent(match[1]):"";if(value==="closed"){document.documentElement.dataset.eveChatSidebar="closed";}}catch{}`;

  useServerInsertedHTML(() => (
    <script dangerouslySetInnerHTML={{ __html: source }} />
  ));

  return null;
}

function readSidebarCookie() {
  const match = document.cookie.match(
    new RegExp(`(?:^|; )${SIDEBAR_COOKIE_NAME}=([^;]*)`),
  );

  if (!match?.[1]) {
    return null;
  }

  return parseSidebarOpen(match[1]);
}

function setSidebarDocumentHint(open: boolean) {
  if (open) {
    delete document.documentElement.dataset.eveChatSidebar;
  } else {
    document.documentElement.dataset.eveChatSidebar = "closed";
  }
}

function AuthTopActions({
  authMode,
  onSignIn,
}: {
  readonly authMode: SetupStatus["authMode"];
  readonly onSignIn: () => void;
}) {
  const usesPassword = authMode === "password";

  return (
    <div className="flex max-w-[calc(100vw-4rem)] items-center gap-1.5">
      <Button
        className="h-8 rounded-md border border-border bg-background/70 px-3 text-sm font-medium text-foreground shadow-sm hover:bg-muted/60"
        onClick={onSignIn}
        type="button"
        variant="outline"
      >
        {usesPassword ? "Sign in" : "Log In"}
      </Button>
      {usesPassword ? null : (
        <Button
          className="h-8 rounded-md bg-foreground px-3 text-sm font-medium text-background hover:bg-foreground/90"
          onClick={onSignIn}
          type="button"
        >
          Sign Up
        </Button>
      )}
    </div>
  );
}

function mergeChatHistory(
  incoming: readonly ChatListItem[],
  current: readonly ChatListItem[],
) {
  const incomingById = new Map(incoming.map((item) => [item.id, item]));
  const currentIds = new Set(current.map((item) => item.id));
  const freshIncoming = incoming.filter((item) => !currentIds.has(item.id));

  return [...freshIncoming, ...current.map((item) => incomingById.get(item.id) ?? item)];
}

function mergePolledChats(
  current: readonly ChatListItem[],
  incoming: readonly ChatListItem[],
) {
  if (incoming.length === 0) return [...current];

  const currentById = new Map(current.map((item) => [item.id, item] as const));
  const used = new Set<string>();
  let changed = false;
  const next: ChatListItem[] = [];

  for (const row of incoming) {
    const existing = currentById.get(row.id);
    used.add(row.id);
    if (!existing) {
      next.push(row);
      changed = true;
      continue;
    }
    const incomingAt = Date.parse(row.updatedAt);
    const existingAt = Date.parse(existing.updatedAt);
    const incomingIsOlder =
      Number.isFinite(incomingAt) &&
      Number.isFinite(existingAt) &&
      incomingAt < existingAt;
    const candidate = incomingIsOlder
      ? existing
      : {
          ...existing,
          ...row,
        };
    if (candidate !== existing) {
      const same =
        candidate.title === existing.title &&
        candidate.updatedAt === existing.updatedAt &&
        candidate.waitingForInput === existing.waitingForInput &&
        candidate.presence === existing.presence &&
        candidate.lastReadAt === existing.lastReadAt &&
        candidate.lastMessagePreview === existing.lastMessagePreview &&
        candidate.isAutomation === existing.isAutomation &&
        candidate.mode === existing.mode &&
        candidate.projectId === existing.projectId &&
        candidate.remoteAgentId === existing.remoteAgentId &&
        candidate.builtinSpecialistKey === existing.builtinSpecialistKey;
      if (!same) changed = true;
    }
    next.push(candidate);
  }

  for (const row of current) {
    if (used.has(row.id)) continue;
    next.push(row);
  }

  return changed ? next : [...current];
}
