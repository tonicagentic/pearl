import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { SessionStore } from "eve/client";
import { setHomeOverviewPage } from "@/components/home/home-overview-context";
import { getAuthCookie } from "../eve-transport";
import { authedVoid } from "../http";
import { enqueueOnBinding } from "./persist-queue";
import { fetchAllGoals } from "../goals-client";
import { fetchProjects } from "../projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "../query-client";
import { fetchIssues } from "../issues-client";
import { setRemoteAgentSelection } from "../remote-agent-selection";
import {
  queueHistoryEdit,
  readHistory,
  reconcileHistory,
  refreshHistory,
  savedHistory,
  subscribeHistory,
} from "../offline/history";
import { hasStore } from "../offline/store";
import { getEphemeralMode, setEphemeralMode } from "../ephemeral-mode";
import { hasPendingAction } from "../message-projection";
import { setPendingSeedMessage } from "../pending-seed-message";
import { toSpokenTurns, type LiveSpokenDraft, type SpokenTurn } from "../../../lib/chat/spoken-turns";
import {
  createChat,
  deleteChat as deleteChatRequest,
  getChat,
  listChats,
  markChatRead,
  renameChat as renameChatRequest,
  saveSpokenTurns as saveSpokenTurnsRequest,
  setChatProject as setChatProjectRequest,
  type ActiveChat,
  type ChatListItem,
  type ChatPresence,
  type CustomAgentRef,
} from "../chats-client";
import {
  ensureObservation,
  releaseObservation,
  syncObservationToView,
} from "./observe-lifecycle";
import { mergeEventsForSnapshot } from "../../../lib/chat/eve-session-recovery";
import { chatListNeedsPresencePoll } from "../../../lib/chat/presence-poll";
import { useAuth } from "../auth";
import {
  appendChatListPage,
  applyChatListPage,
  applyChatMeta,
  applyChatPresence,
  isCurrentGeneration,
} from "./list-reducer";
import { useNetworkStatus } from "../network-status";
import {
  startAgentConnectionWarmOnAppState,
  warmAgentConnection,
} from "../agent-connection-warm";
import { reconnectSession } from "./session-reconnect";
import {
  applyCatchUpFlush,
  shouldKeepPendingDraft,
} from "./catch-up";
import { eventsMayChangeWait } from "./presence-sync";
import { IDLE_POLL_MS, PRESENCE_POLL_MS } from "./constants";
import type { ChatBinding } from "./binding";
import { buildStore as buildStoreFromChat } from "./build-store";
import {
  evictRetainedOverflow as evictRetainedOverflowMap,
  releaseRetainedStore,
  touchRetainedMap,
} from "./retained-stores";
import {
  ActiveChatActionsContext,
  ActiveChatContext,
  ChatListContext,
  type ActiveChatActionsValue,
  type ActiveChatContextValue,
  type ChatListContextValue,
} from "./context-value";
import { runActiveStoreEffect } from "./store-callbacks";

/** A store keeps its own chat identity even while another chat is selected. */
export function ChatsProvider({ children }: { readonly children: ReactNode }) {
  const { signedIn } = useAuth();
  const queryClient = useQueryClient();
  const { offline, reportNetworkFailure, reportNetworkSuccess } =
    useNetworkStatus();
  const wasOfflineRef = useRef(offline);
  const historyController = useRef(new AbortController());
  const readerRef = useRef<SessionStore | null>(null);
  const [savedTranscript, setSavedTranscript] = useState<readonly SpokenTurn[] | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  const selectionGeneration = useRef(0);
  const listGeneration = useRef(0);
  const loadMoreInFlight = useRef(false);
  const [bindings] = useState(() => new WeakMap<SessionStore, ChatBinding>());
  // LRU of hydrated stores (Map insertion order = oldest → newest). Reselecting
  // a retained id must not create a second writer for the same chat.
  const [retainedStores] = useState(() => new Map<string, SessionStore>());
  const activeStoreRef = useRef<SessionStore | null>(null);
  /** Unsubscribe helpers for background working observers (warm transcript sync). */
  const backgroundPresenceUnsubs = useRef(
    new Map<SessionStore, () => void>(),
  );
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectIdState] = useState<string | null>(null);
  const activeProjectIdRef = useRef<string | null>(null);
  const [activeCustomAgent, setActiveCustomAgentState] =
    useState<CustomAgentRef | null>(null);
  const activeCustomAgentRef = useRef<CustomAgentRef | null>(null);
  const [activeBuiltinSpecialistKey, setActiveBuiltinSpecialistKeyState] =
    useState<string | null>(null);
  const activeBuiltinSpecialistKeyRef = useRef<string | null>(null);
  const [newChatEntry, setNewChatEntry] = useState(0);
  const [activeTitle, setActiveTitle] = useState("New chat");
  const [chats, setChats] = useState<readonly ChatListItem[]>(() => signedIn ? savedHistory() : []);
  const [cursor, setCursor] = useState<string | null>(null);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatsReady, setChatsReady] = useState(false);
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [spokenTurns, setSpokenTurns] = useState<readonly SpokenTurn[]>([]);
  const [quickTurns, setQuickTurns] = useState<readonly SpokenTurn[]>([]);

  const setActiveCustomAgent = useCallback((agent: CustomAgentRef | null) => {
    activeCustomAgentRef.current = agent;
    setActiveCustomAgentState(agent);
    const store = activeStoreRef.current;
    if (store) {
      const binding = bindings.get(store);
      if (binding) binding.customAgent = agent;
    }
  }, [bindings]);

  const setActiveProjectId = useCallback((projectId: string | null) => {
    activeProjectIdRef.current = projectId;
    setActiveProjectIdState(projectId);
    const store = activeStoreRef.current;
    if (store) {
      const binding = bindings.get(store);
      if (binding) binding.projectId = projectId;
    }
  }, [bindings]);

  const releaseRetained = useCallback(
    (chatId: string, candidate: SessionStore) => {
      releaseRetainedStore(chatId, candidate, bindings, retainedStores);
    },
    [bindings, retainedStores],
  );

  const evictRetainedOverflow = useCallback(() => {
    evictRetainedOverflowMap({
      bindings,
      retainedStores,
      activeStore: activeStoreRef.current,
      release: releaseRetained,
    });
  }, [bindings, retainedStores, releaseRetained]);

  const touchRetained = useCallback(
    (chatId: string, next: SessionStore) => {
      touchRetainedMap({
        chatId,
        next,
        bindings,
        retainedStores,
        evict: evictRetainedOverflow,
      });
    },
    [bindings, retainedStores, evictRetainedOverflow],
  );

  const buildStore = useCallback(
    (chat: ActiveChat | null) =>
      buildStoreFromChat({ chat, bindings, touchRetained }),
    [bindings, touchRetained],
  );

  const reloadChats = useCallback(async (options?: { readonly silent?: boolean }) => {
    if (wasOfflineRef.current || historyController.current.signal.aborted) return;
    const silent = options?.silent === true;
    const stamp = ++listGeneration.current;
    if (!silent) setChatsLoading(true);

    try {
      const page = await listChats(null);
      if (!isCurrentGeneration(stamp, listGeneration.current)) return;
      refreshHistory(page.chats, historyController.current.signal);
      setChats((current) =>
        applyChatListPage({
          current,
          page: page.chats,
          silent,
        }),
      );
      // Only reset the cursor on a full replace; silent merges keep pagination.
      if (!silent) {
        setCursor(page.nextCursor);
      } else {
        setCursor((current) => current ?? page.nextCursor);
      }
      setChatsError(null);
    } catch {
      if (!isCurrentGeneration(stamp, listGeneration.current)) return;
      const local = savedHistory();
      if (local.length) setChats(local);
      // Preserve the last successful list but expose the offline state.
      setChatsError("Could not load history. Check your connection and retry.");
    } finally {
      if (isCurrentGeneration(stamp, listGeneration.current)) {
        if (!silent) setChatsLoading(false);
        // The chats list can mount after this fetch (billing gate). A loading
        // edge the list itself never saw must not keep the empty state hidden.
        setChatsReady(true);
      }
    }
  }, []);

  const loadMoreChats = useCallback(async () => {
    if (wasOfflineRef.current || !cursor || loadMoreInFlight.current) {
      return;
    }

    loadMoreInFlight.current = true;
    setChatsLoading(true);

    try {
      const page = await listChats(cursor);
      setChats((current) => appendChatListPage(current, page.chats));
      setCursor(page.nextCursor);
      setChatsError(null);
    } catch {
      setChatsError("Could not load more chats. Tap Load more to retry.");
    } finally {
      loadMoreInFlight.current = false;
      setChatsLoading(false);
    }
  }, [cursor]);

  // One store per active chat; rebuilt only when the selection changes.
  const [store, setStore] = useState(() =>
    buildStoreFromChat({ chat: null, bindings, touchRetained: () => {} }),
  );

  /** After switching away from a store, only trim the LRU if over capacity. */
  const pruneIdleStore = useCallback((_prior: SessionStore | null) => {
    evictRetainedOverflow();
  }, [evictRetainedOverflow]);

  const patchChatPresence = useCallback(
    (
      chatId: string,
      presence: ChatPresence,
      updatedAt?: string,
    ) => {
      setChats((current) =>
        applyChatPresence(current, chatId, presence, updatedAt),
      );
    },
    [],
  );

  const patchChatMeta = useCallback(
    (
      chatId: string,
      meta: { readonly title?: string; readonly updatedAt?: string },
    ) => {
      refreshHistory([{ id: chatId, updatedAt: meta.updatedAt }], historyController.current.signal);
      if (meta.title && activeChatIdRef.current === chatId) {
        setActiveTitle(meta.title);
      }
      const retained = retainedStores.get(chatId);
      if (retained && meta.title) {
        const binding = bindings.get(retained);
        if (binding) binding.title = meta.title;
      }
      setChats((current) => applyChatMeta(current, chatId, meta));
    },
    [bindings, retainedStores],
  );

  const bindQuickChat = useCallback(
    (
      chatId: string,
      meta?: { readonly title?: string; readonly updatedAt?: string },
    ) => {
      const active = activeStoreRef.current;
      const binding = active ? bindings.get(active) : undefined;
      const updatedAt = meta?.updatedAt ?? new Date().toISOString();
      refreshHistory([{ id: chatId, updatedAt }], historyController.current.signal);
      const title = meta?.title?.trim() || "New chat";
      if (binding) {
        binding.id = chatId;
        if (meta?.title) binding.title = title;
      }
      if (active) {
        touchRetained(chatId, active);
      }
      activeChatIdRef.current = chatId;
      setActiveChatId(chatId);
      if (meta?.title) setActiveTitle(title);
      setChats((current) => {
        if (current.some((row) => row.id === chatId)) {
          return applyChatMeta(current, chatId, {
            updatedAt,
            ...(meta?.title ? { title } : {}),
          });
        }
        return [
          {
            id: chatId,
            title,
            updatedAt,
            projectId: activeProjectIdRef.current,
            remoteAgentId: null,
            builtinSpecialistKey: null,
            waitingForInput: false,
            presence: "idle" as const,
            mode: "quick" as const,
          },
          ...current,
        ];
      });
    },
    [bindings, touchRetained],
  );

  const markActiveChatRead = useCallback((chatId: string) => {
    if (wasOfflineRef.current) return;
    // Optimistic: opening clears unread; waiting/working stay visible.
    // Callers with a live session wait until resume() settles so the unseen
    // message has painted before the row loses its unread mark.
    setChats((current) => {
      const index = current.findIndex((chat) => chat.id === chatId);
      if (index < 0) return current;
      const existing = current[index]!;
      if (existing.presence !== "unread") return current;
      const next = [...current];
      next[index] = {
        ...existing,
        presence: "idle",
        waitingForInput: false,
      };
      return next;
    });
    void markChatRead(chatId).catch(() => {
      // List will reconcile on the next reload.
    });
  }, []);

  // Each callback closes over its own binding. A stream finishing after a chat
  // switch must NEVER write its events into the newly selected chat.
  useEffect(() => {
    if (readerRef.current === store) return;
    return runActiveStoreEffect({
      store,
      bindings,
      activeStoreRef,
      activeChatIdRef,
      activeProjectIdRef,
      activeCustomAgentRef,
      backgroundPresenceUnsubs,
      setPersistenceError,
      setPendingMessage,
      setActiveTitle,
      setChats,
      setActiveChatId,
      setActiveProjectIdState,
      setSpokenTurns,
      setQuickTurns,
      setConnectionError,
      reloadChats,
      touchRetained,
      evictRetainedOverflow,
      patchChatPresence,
      markActiveChatRead,
    });
  }, [
    store,
    reloadChats,
    bindings,
    touchRetained,
    evictRetainedOverflow,
    patchChatPresence,
    markActiveChatRead,
  ]);

  const reconnect = useCallback(
    async (source?: SessionStore): Promise<boolean> => {
      const target = source ?? activeStoreRef.current;
      if (!target?.snapshot.session) return true;
      const binding = bindings.get(target);
      if (binding) ensureObservation(binding, () => target.observe());
      const result = await reconnectSession(target);
      if (result.ok) {
        if (activeStoreRef.current === target) {
          if (binding) {
            applyCatchUpFlush(target, binding);
            syncObservationToView(
              binding,
              target.snapshot.view,
              () => target.observe(),
            );
          }
          setConnectionError(null);
        }
        return true;
      }
      if (activeStoreRef.current === target) {
        setConnectionError(result.error);
      }
      return false;
    },
    [bindings],
  );

  // When iOS/Android returns the process to the foreground, reattach every
  // retained store that still has a session (not only busy ones).
  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next !== "active") {
        return;
      }
      for (const candidate of [
        activeStoreRef.current,
        ...retainedStores.values(),
      ]) {
        if (!candidate?.snapshot.session) continue;
        void reconnect(candidate);
      }
    };
    const subscription = AppState.addEventListener("change", onChange);
    return () => {
      subscription.remove();
    };
  }, [retainedStores, reconnect]);

  const resumeChatFromPush = useCallback(
    (chatId: string) => {
      const candidate =
        (activeChatIdRef.current === chatId
          ? activeStoreRef.current
          : null) ??
        retainedStores.get(chatId) ??
        null;
      if (candidate?.snapshot.session) {
        void reconnect(candidate);
        return;
      }
      // Evicted store: hydrate so presence / HITL can resume without opening.
      void getChat(chatId)
        .then((chat) => {
          if (!chat?.session) return;
          if (retainedStores.has(chatId) || activeChatIdRef.current === chatId) {
            return;
          }
          const next = buildStore(chat);
          void reconnect(next);
        })
        .catch(() => {
          // Presence poll / next open will catch up.
        });
    },
    [retainedStores, reconnect, buildStore],
  );

  const selectChat = useCallback(
    async (
      chatId: string,
      options?: { readonly switchToChatTab?: boolean },
    ): Promise<boolean> => {
      const switchToChatTab = options?.switchToChatTab ?? true;
      setEphemeralMode(false);
      const generation = ++selectionGeneration.current;
      const openSaved = () => {
        const saved = readHistory(chatId);
        if (!saved) return false;
        // The archive has no runtime cursor, authorizations, or pending sends.
        // Its empty placeholder never enters the writer LRU or receives callbacks.
        const reader = buildStore(null);
        readerRef.current = reader;
        activeStoreRef.current = reader;
        activeChatIdRef.current = chatId;
        setActiveChatId(chatId);
        setActiveTitle(saved.row.title);
        activeProjectIdRef.current = saved.row.projectId;
        setActiveProjectIdState(saved.row.projectId);
        activeCustomAgentRef.current = null;
        setActiveCustomAgentState(null);
        activeBuiltinSpecialistKeyRef.current = saved.row.builtinSpecialistKey;
        setActiveBuiltinSpecialistKeyState(saved.row.builtinSpecialistKey);
        setRemoteAgentSelection(null);
        setSpokenTurns([]);
        setQuickTurns([]);
        setPendingMessage(null);
        setPersistenceError(null);
        setConnectionError(null);
        setSavedTranscript(saved.turns);
        setStore(reader);
        if (switchToChatTab) setHomeOverviewPage("chat", "tap");
        return true;
      };
      if (chatId === activeChatIdRef.current && (!readerRef.current || offline)) {
        const active = activeStoreRef.current;
        // Specialist threads open on Home with the thread visible.
        if (switchToChatTab) setHomeOverviewPage("chat", "tap");
        if (offline) return true;
        if (active?.snapshot.session) {
          // Reconnect flushes catch-up; mark read after the gap has painted.
          void reconnect(active).then((ok) => {
            if (ok && activeChatIdRef.current === chatId) {
              markActiveChatRead(chatId);
            }
          });
        } else {
          markActiveChatRead(chatId);
        }
        return true;
      }
      setSelectionError(null);
      if (offline) {
        if (openSaved()) return true;
        setSelectionError("This conversation hasn’t been saved on this device yet.");
        return false;
      }
      const retained = retainedStores.get(chatId);
      if (retained) {
        readerRef.current = null;
        setSavedTranscript(null);
        const prior = activeStoreRef.current;
        const binding = bindings.get(retained)!;
        activeStoreRef.current = retained;
        activeChatIdRef.current = chatId;
        setActiveChatId(chatId);
        setActiveTitle(binding.title);
        activeProjectIdRef.current = binding.projectId;
        setActiveProjectIdState(binding.projectId);
        activeCustomAgentRef.current = binding.customAgent;
        setActiveCustomAgentState(binding.customAgent);
        activeBuiltinSpecialistKeyRef.current = binding.builtinSpecialistKey;
        setActiveBuiltinSpecialistKeyState(binding.builtinSpecialistKey);
        if (switchToChatTab) setHomeOverviewPage("chat", "tap");
        setRemoteAgentSelection(binding.remoteAgentId);
        // Empty carry-out auto-sends. Pending with history is an unconfirmed
        // send — keep it for the retry ladder; do not auto-send into history.
        const hasHistory =
          Boolean(retained.snapshot.session) ||
          retained.snapshot.events.length > 0 ||
          retained.snapshot.messages.length > 0;
        const hasConsumed = retained.snapshot.events.some(
          (event) => event.type === "delivery.consumed",
        );
        const pending = shouldKeepPendingDraft({
          pendingMessage: binding.pendingMessage,
          hasHistory,
          hasConsumed,
        });
        if (!pending) binding.pendingMessage = null;
        setPendingMessage(pending);
        setSpokenTurns([]);
        setQuickTurns([]);
        setPersistenceError(binding.syncFailed ? "Save failed" : null);
        touchRetained(chatId, retained);
        setStore(retained);
        pruneIdleStore(prior);
        // Sessioned stores mark read after resume in the observe effect.
        if (!retained.snapshot.session) markActiveChatRead(chatId);
        // Retained stores skip a network round-trip; refresh spoken / quick turns.
        void getChat(chatId).then((fresh) => {
          if (activeChatIdRef.current === chatId && fresh) {
            setSpokenTurns(fresh.spokenTurns ?? []);
            setQuickTurns(fresh.quickTurns ?? []);
            binding.customAgent = fresh.customAgent ?? null;
            activeCustomAgentRef.current = fresh.customAgent ?? null;
            setActiveCustomAgentState(fresh.customAgent ?? null);
            binding.builtinSpecialistKey = fresh.builtinSpecialistKey ?? null;
            activeBuiltinSpecialistKeyRef.current =
              fresh.builtinSpecialistKey ?? null;
            setActiveBuiltinSpecialistKeyState(
              fresh.builtinSpecialistKey ?? null,
            );
          }
        }).catch(() => {
          // A reconnect can race another outage. Keep the retained session.
        });
        return true;
      }
      try {
        const remote = await getChat(chatId);
        if (generation !== selectionGeneration.current) return false;
        const chat = remote && reconcileHistory([remote])[0];
        if (!chat) {
          setSelectionError("Conversation not found. Reload history and try again.");
          return false;
        }
        readerRef.current = null;
        setSavedTranscript(null);
        const nextStore = buildStore(chat);
        // Empty carry-out chats auto-send. A pending marker with history is
        // an unconfirmed send after a force-quit — keep it for the retry ladder
        // when delivery.consumed is missing; never auto-send into history.
        const hasHistory =
          Boolean(chat.session) || chat.events.length > 0;
        const hasConsumed = chat.events.some(
          (event) => event.type === "delivery.consumed",
        );
        const stillPending = shouldKeepPendingDraft({
          pendingMessage: chat.pendingUserMessage,
          hasHistory,
          hasConsumed,
        });
        bindings.get(nextStore)!.pendingMessage = stillPending;
        const prior = activeStoreRef.current;
        activeStoreRef.current = nextStore;
        activeChatIdRef.current = chat.id;
        setActiveChatId(chat.id);
        setActiveTitle(chat.title);
        activeProjectIdRef.current = chat.projectId ?? null;
        setActiveProjectIdState(chat.projectId ?? null);
        activeCustomAgentRef.current = chat.customAgent ?? null;
        setActiveCustomAgentState(chat.customAgent ?? null);
        activeBuiltinSpecialistKeyRef.current =
          chat.builtinSpecialistKey ?? null;
        setActiveBuiltinSpecialistKeyState(chat.builtinSpecialistKey ?? null);
        if (switchToChatTab) setHomeOverviewPage("chat", "tap");
        setRemoteAgentSelection(chat.remoteAgentId ?? null);
        setPendingMessage(stillPending);
        setSpokenTurns(chat.spokenTurns ?? []);
        setQuickTurns(chat.quickTurns ?? []);
        setPersistenceError(null);
        setStore(nextStore);
        pruneIdleStore(prior);
        // Sessioned stores mark read after resume in the observe effect.
        if (!chat.session) markActiveChatRead(chat.id);
        return true;
      } catch {
        if (generation === selectionGeneration.current) {
          if (openSaved()) return true;
          setSelectionError("Could not open conversation. Check your connection and try again.");
        }
        return false;
      }
    },
    [
      buildStore,
      bindings,
      retainedStores,
      touchRetained,
      pruneIdleStore,
      markActiveChatRead,
      reconnect,
      offline,
    ],
  );

  const newChat = useCallback(() => {
    // New chat only clears local UI + builds a fresh SessionStore. Do not
    // store.end() — the prior server session may still be useful in Recents.
    const priorChatId = activeChatIdRef.current;
    ++selectionGeneration.current;
    readerRef.current = null;
    setSavedTranscript(null);
    activeChatIdRef.current = null;
    setActiveChatId(null);
    activeProjectIdRef.current = null;
    setActiveProjectIdState(null);
    activeCustomAgentRef.current = null;
    setActiveCustomAgentState(null);
    activeBuiltinSpecialistKeyRef.current = null;
    setActiveBuiltinSpecialistKeyState(null);
    setRemoteAgentSelection(null);
    setNewChatEntry((current) => current + 1);
    setActiveTitle("New chat");
    setPendingMessage(null);
    setSpokenTurns([]);
    setQuickTurns([]);
    setPersistenceError(null);
    setSelectionError(null);
    // Drop durable composer attachments for the prior chat and the draft key.
    void import("../pending-attachments").then(
      ({ clearPendingAttachments, chatAttachmentKey, PENDING_ATTACHMENTS_DRAFT_KEY }) => {
        clearPendingAttachments(chatAttachmentKey(priorChatId));
        clearPendingAttachments(PENDING_ATTACHMENTS_DRAFT_KEY);
      },
    );
    const nextStore = buildStore(null);
    const prior = activeStoreRef.current;
    activeStoreRef.current = nextStore;
    setStore(nextStore);
    pruneIdleStore(prior);
    // Prewarm the empty writer once auth is present (signed-in effect also
    // prewarms; this covers in-session New Chat).
    if (!wasOfflineRef.current && getAuthCookie()) {
      void nextStore.prewarm().catch(() => {});
    }
  }, [buildStore, pruneIdleStore]);

  /** Fresh chat + one-shot auto-send once SeedMessageBridge sees an empty composer. */
  const startNewChatWithMessage = useCallback(
    (text: string) => {
      newChat();
      setPendingSeedMessage(text);
    },
    [newChat],
  );

  const saveSpokenTurns = useCallback(
    async (drafts: readonly LiveSpokenDraft[]) => {
      if (getEphemeralMode()) {
        setSpokenTurns(toSpokenTurns("temporary", drafts));
        return;
      }
      const store = activeStoreRef.current;
      if (!store) throw new Error("Could not save the live conversation to this chat.");
      const binding = bindings.get(store);
      if (!binding) throw new Error("Could not save the live conversation to this chat.");

      let chatId = binding.id;
      const projectId = binding.projectId ?? activeProjectIdRef.current ?? null;
      if (!chatId) {
        const created = await createChat(undefined, projectId, undefined, {
          builtinSpecialistKey:
            binding.builtinSpecialistKey ??
            activeBuiltinSpecialistKeyRef.current,
        });
        chatId = created.id;
        binding.id = created.id;
        binding.projectId = created.projectId ?? projectId;
        binding.title = created.title;
        if (created.builtinSpecialistKey) {
          binding.builtinSpecialistKey = created.builtinSpecialistKey;
        }
        activeChatIdRef.current = created.id;
        setActiveChatId(created.id);
        setActiveTitle(created.title);
        activeProjectIdRef.current = binding.projectId;
        setActiveProjectIdState(binding.projectId);
        if (!binding.builtinSpecialistKey) {
          setChats((current) => [
            {
              ...created,
              waitingForInput: false,
              presence: "idle" as const,
            },
            ...current.filter((chat) => chat.id !== created.id),
          ]);
        }
        touchRetained(created.id, store);
      }

      const saved = await saveSpokenTurnsRequest(chatId, drafts);
      refreshHistory([{ id: chatId }], historyController.current.signal);
      // A switch mid-save must not paint this transcript onto another thread.
      if (activeChatIdRef.current !== chatId) {
        void reloadChats({ silent: true });
        return;
      }
      setSpokenTurns(saved);
      setActiveTitle((current) =>
        current === "New chat" && saved[0]
          ? saved.find((turn) => turn.role === "user")?.text.slice(0, 48) || current
          : current,
      );
      void reloadChats({ silent: true });
    },
    [bindings, reloadChats, touchRetained],
  );

  const deleteChat = useCallback(
    async (chatId: string) => {
      const queued = hasStore();
      if (queued) queueHistoryEdit(chatId, { kind: "delete" }, undefined, queryClient);
      // Retire the server session when we still hold a writer, then drop Pearl
      // persistence. New Chat must not end(); delete must.
      const retained = retainedStores.get(chatId);
      if (retained) {
        const binding = bindings.get(retained);
        releaseObservation(binding ?? { stopObserving: null });
        if (!wasOfflineRef.current && retained.snapshot.session) {
          void retained.end().catch(() => {});
        }
        retainedStores.delete(chatId);
      }
      if (!queued) await deleteChatRequest(chatId);
      setChats((current) => current.filter((chat) => chat.id !== chatId));
      if (activeChatIdRef.current === chatId) {
        newChat();
      }
    },
    [bindings, newChat, retainedStores, queryClient],
  );

  const renameChat = useCallback(
    async (chatId: string, title: string) => {
      const normalized = title.replace(/\s+/g, " ").trim();
      if (!normalized) throw new Error("Title cannot be empty.");
      const next = normalized.length > 72 ? `${normalized.slice(0, 69).trimEnd()}...` : normalized;
      const renamed = hasStore()
        ? { title: next, updatedAt: queueHistoryEdit(chatId, { kind: "rename", title: next },
            chats.find((row) => row.id === chatId), queryClient) }
        : await renameChatRequest(chatId, next);
      setChats((current) =>
        current.map((chat) =>
          chat.id === chatId
            ? { ...chat, title: renamed.title, updatedAt: renamed.updatedAt }
            : chat,
        ),
      );
      const retained = retainedStores.get(chatId);
      if (retained) {
        const binding = bindings.get(retained);
        if (binding) binding.title = renamed.title;
      }
      if (activeChatIdRef.current === chatId) {
        setActiveTitle(renamed.title);
      }
    },
    [bindings, retainedStores, chats, queryClient],
  );

  const setChatProject = useCallback(
    async (chatId: string, projectId: string | null) => {
      if (hasStore()) {
        queueHistoryEdit(chatId, { kind: "move", projectId }, chats.find((row) => row.id === chatId), queryClient);
      } else {
        await setChatProjectRequest(chatId, projectId);
      }
      setChats((current) =>
        current.map((chat) =>
          chat.id === chatId ? { ...chat, projectId } : chat,
        ),
      );
      const retained = retainedStores.get(chatId);
      if (retained) {
        const binding = bindings.get(retained);
        if (binding) binding.projectId = projectId;
      }
      if (activeChatIdRef.current === chatId) {
        activeProjectIdRef.current = projectId;
        setActiveProjectIdState(projectId);
      }
    },
    [bindings, retainedStores, chats, queryClient],
  );

  const wasSendPrepared = useCallback(
    (source: SessionStore) => bindings.get(source)?.sendPrepared ?? false,
    [bindings],
  );

  const clearPendingMessage = useCallback(
    (source: SessionStore, reason?: "denied") => {
      const binding = bindings.get(source);
      if (!binding) return;
      const { id, pendingMessage } = binding;
      if (reason === "denied" && id && pendingMessage && binding.sendPrepared) {
        // Follow the pending marker's write on this chat's ordered queue.
        // A timeout is ambiguous and must leave the recovery marker intact.
        const credential = getAuthCookie();
        enqueueOnBinding(binding, async () => {
          if (!credential || credential !== getAuthCookie()) return;
          await authedVoid(`/api/chats/${encodeURIComponent(id)}/sync`, {
            method: "POST", json: { deniedPendingMessage: pendingMessage },
          });
        });
      }
      binding.pendingMessage = null;
      if (activeStoreRef.current === source) setPendingMessage(null);
    },
    [bindings],
  );

  const recoverDeadSession = useCallback(
    (source: SessionStore) => {
      const binding = bindings.get(source);
      if (!binding || binding.sessionRecoveryAttempted) return false;
      binding.sessionRecoveryAttempted = true;
      binding.archivedEvents = [
        ...mergeEventsForSnapshot(
          binding.archivedEvents,
          source.snapshot.events,
        ),
      ];
      // Keep absolute next index — archived length is only a local window.
      binding.eventIndex = Math.max(
        binding.eventIndex,
        binding.confirmedNextIndex,
      );
      source.newSession();
      return true;
    },
    [bindings],
  );

  const clearSessionRecovery = useCallback(
    (source: SessionStore) => {
      const binding = bindings.get(source);
      if (binding) binding.sessionRecoveryAttempted = false;
    },
    [bindings],
  );

  const clearConnectionError = useCallback(() => {
    setConnectionError(null);
  }, []);

  const retrySync = useCallback(async () => {
    await bindings.get(store)?.retrySync?.();
  }, [store, bindings]);

  // Foreground: retry a stuck save the same way Resume reattaches the stream.
  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next !== "active") return;
      const active = activeStoreRef.current;
      const binding = active ? bindings.get(active) : null;
      if (binding?.syncFailed) void retrySync();
    };
    const subscription = AppState.addEventListener("change", onChange);
    return () => subscription.remove();
  }, [bindings, retrySync]);

  // Keep the Recents presence mark in sync with the open chat's live store.
  // Only rescan pending person-waits when status flips or an interaction-shaped
  // event arrives — content.delta must not walk the whole conversation.
  useEffect(() => {
    const chatId = activeChatId;
    if (!chatId) return;
    let wasBusy =
      store.snapshot.status === "busy" || store.snapshot.status === "resuming";
    let lastWaiting = hasPendingAction(store.snapshot);
    let lastStatus = store.snapshot.status;
    let lastEvents = store.snapshot.events;
    const syncPresence = () => {
      const { status, events } = store.snapshot;
      const busy = status === "busy" || status === "resuming";
      const statusChanged = status !== lastStatus;
      lastStatus = status;
      let waiting = lastWaiting;
      if (statusChanged || eventsMayChangeWait(lastEvents, events)) {
        waiting = hasPendingAction(store.snapshot);
        lastWaiting = waiting;
      }
      lastEvents = events;
      const presence: ChatPresence = waiting
        ? "waiting"
        : status === "busy"
          ? "working"
          : "idle";
      // A turn that just finished while this chat is open stays read.
      if (wasBusy && !busy && !waiting) {
        void markChatRead(chatId).catch(() => {});
      }
      wasBusy = busy;
      patchChatPresence(chatId, presence);
    };
    syncPresence();
    return store.subscribe(syncPresence);
  }, [store, activeChatId, patchChatPresence]);

  const detachAllStores = useCallback(() => {
    for (const unsub of backgroundPresenceUnsubs.current.values()) {
      unsub();
    }
    backgroundPresenceUnsubs.current.clear();
    for (const [chatId, candidate] of [...retainedStores.entries()]) {
      const binding = bindings.get(candidate);
      binding?.stopObserving?.();
      if (binding) {
        binding.stopObserving = null;
        if (binding.timer) {
          clearTimeout(binding.timer);
          binding.timer = null;
        }
      }
      void candidate.cancel().catch(() => {});
      retainedStores.delete(chatId);
    }
    const active = activeStoreRef.current;
    if (active) {
      const binding = bindings.get(active);
      binding?.stopObserving?.();
      if (binding) {
        binding.stopObserving = null;
        if (binding.timer) {
          clearTimeout(binding.timer);
          binding.timer = null;
        }
      }
      void active.cancel().catch(() => {});
    }
  }, [bindings, retainedStores]);

  // Prewarm empty writer once signed in (no session yet).
  useEffect(() => {
    if (!signedIn || offline) return;
    const active = activeStoreRef.current;
    if (!active || active === readerRef.current || active.snapshot.session) return;
    if (active.snapshot.status === "resuming") return;
    void active.prewarm().catch(() => {});
  }, [signedIn, offline, store]);

  // Keep TLS/HTTP warm for quick path + REST after auth and on foreground.
  useEffect(() => {
    if (!signedIn || offline) return;
    const hooks = {
      onSuccess: reportNetworkSuccess,
      onFailure: reportNetworkFailure,
    };
    warmAgentConnection(hooks);
    return startAgentConnectionWarmOnAppState(hooks);
  }, [signedIn, offline, reportNetworkFailure, reportNetworkSuccess]);

  // Warm projects/goals/tasks shortly after boot so cold-launch chat loading
  // and TLS prewarm get uncontested bandwidth.
  useEffect(() => {
    if (!signedIn || offline) return;
    const timer = setTimeout(() => {
      void queryClient.prefetchQuery({
        queryKey: queryKeys.projects,
        queryFn: fetchProjects,
        staleTime: DOMAIN_LIST_STALE_MS,
      });
      void queryClient.prefetchQuery({
        queryKey: queryKeys.goals,
        queryFn: fetchAllGoals,
        staleTime: DOMAIN_LIST_STALE_MS,
      });
      void queryClient.prefetchQuery({
        queryKey: queryKeys.tasks,
        queryFn: fetchIssues,
        staleTime: DOMAIN_LIST_STALE_MS,
      });
    }, 1200);
    return () => clearTimeout(timer);
  }, [signedIn, offline, queryClient]);

  const cancelHistory = useCallback(() => {
    historyController.current.abort();
    ++selectionGeneration.current;
    ++listGeneration.current;
  }, []);

  // The auth provider restores the bearer asynchronously; load when signed in.
  // On sign-out (or provider remount via accountKey), stop streams so a stale
  // bearer cannot keep writing after sessionInvalid().
  useEffect(() => {
    if (!signedIn) {
      detachAllStores();
      return;
    }
    historyController.current = new AbortController();
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) void reloadChats(); });
    return () => {
      cancelled = true;
      cancelHistory();
      detachAllStores();
    };
  }, [signedIn, reloadChats, detachAllStores, cancelHistory]);

  useEffect(() => {
    if (!signedIn || !offline) return;
    ++listGeneration.current;
    const showSaved = () => {
      setChats(savedHistory());
      setCursor(null);
      setChatsReady(true);
      setChatsLoading(false);
      setChatsError(null);
    };
    showSaved();
    return subscribeHistory(showSaved);
  }, [signedIn, offline]);

  // Presence backstop while the app is active. Fast when any row is
  // working/waiting/unread; idle lists back off and rely on push + foreground.
  const needsFastPresencePoll = chatListNeedsPresencePoll(chats);
  useEffect(() => {
    if (!signedIn || offline) return;
    const intervalMs = needsFastPresencePoll ? PRESENCE_POLL_MS : IDLE_POLL_MS;
    const tick = () => {
      if (AppState.currentState !== "active") return;
      void reloadChats({ silent: true });
    };
    const timer = setInterval(tick, intervalMs);
    return () => clearInterval(timer);
  }, [signedIn, reloadChats, offline, needsFastPresencePoll]);

  // Foreground refresh so idle backoff does not miss updates while backgrounded.
  const lastForegroundReloadRef = useRef(0);
  useEffect(() => {
    if (!signedIn || offline) return;
    const onChange = (state: AppStateStatus) => {
      if (state !== "active") return;
      const now = Date.now();
      if (now - lastForegroundReloadRef.current < 5_000) return;
      lastForegroundReloadRef.current = now;
      void reloadChats({ silent: true });
    };
    const sub = AppState.addEventListener("change", onChange);
    return () => sub.remove();
  }, [signedIn, offline, reloadChats]);

  // Coming back online: refresh presence and reattach the open session.
  useEffect(() => {
    const wasOffline = wasOfflineRef.current;
    wasOfflineRef.current = offline;
    if (!signedIn || offline || !wasOffline) return;
    setConnectionError(null);
    void reloadChats({ silent: true });
    const active = activeStoreRef.current;
    if (readerRef.current && activeChatIdRef.current) {
      void selectChat(activeChatIdRef.current, { switchToChatTab: false });
    } else if (active?.snapshot.session) {
      void reconnect(active);
    }
  }, [offline, signedIn, reloadChats, reconnect, selectChat]);

  const getActiveStore = useCallback(() => {
    const current = activeStoreRef.current;
    if (!current) throw new Error("No active chat store.");
    return current;
  }, []);

  const getActiveChatId = useCallback(
    () => activeChatIdRef.current,
    [],
  );

  const getActiveCustomAgent = useCallback(
    () => activeCustomAgentRef.current,
    [],
  );

  const listValue = useMemo(
    (): ChatListContextValue => ({
      chats,
      chatsLoading,
      chatsReady,
      chatsError,
      hasMoreChats: cursor !== null,
      loadMoreChats,
      reloadChats,
      patchChatPresence,
      patchChatMeta,
      deleteChat,
      renameChat,
      setChatProject,
    }),
    [
      chats,
      chatsLoading,
      chatsReady,
      chatsError,
      cursor,
      loadMoreChats,
      reloadChats,
      patchChatPresence,
      patchChatMeta,
      deleteChat,
      renameChat,
      setChatProject,
    ],
  );

  const activeValue = useMemo(
    (): ActiveChatContextValue => ({
      store,
      getActiveStore,
      getActiveChatId,
      getActiveCustomAgent,
      activeChatId,
      activeProjectId,
      setActiveProjectId,
      activeCustomAgent,
      setActiveCustomAgent,
      activeBuiltinSpecialistKey,
      newChatEntry,
      activeTitle,
      resumeChatFromPush,
      reconnect,
      selectChat,
      selectionError,
      persistenceError,
      connectionError,
      clearConnectionError,
      clearSessionRecovery,
      pendingMessage,
      retrySync,
      wasSendPrepared,
      clearPendingMessage,
      recoverDeadSession,
      newChat,
      startNewChatWithMessage,
      savedTranscript,
      spokenTurns,
      saveSpokenTurns,
      quickTurns,
      setQuickTurns,
      bindQuickChat,
    }),
    [
      store,
      getActiveStore,
      getActiveChatId,
      getActiveCustomAgent,
      activeChatId,
      activeProjectId,
      setActiveProjectId,
      activeCustomAgent,
      setActiveCustomAgent,
      activeBuiltinSpecialistKey,
      newChatEntry,
      activeTitle,
      resumeChatFromPush,
      reconnect,
      selectChat,
      selectionError,
      persistenceError,
      connectionError,
      clearConnectionError,
      clearSessionRecovery,
      pendingMessage,
      retrySync,
      wasSendPrepared,
      clearPendingMessage,
      recoverDeadSession,
      newChat,
      startNewChatWithMessage,
      savedTranscript,
      spokenTurns,
      saveSpokenTurns,
      quickTurns,
      setQuickTurns,
      bindQuickChat,
    ],
  );

  const activeActionsValue = useMemo(
    (): ActiveChatActionsValue => ({
      getActiveStore,
      getActiveChatId,
      getActiveCustomAgent,
      setActiveProjectId,
      setActiveCustomAgent,
      resumeChatFromPush,
      reconnect,
      selectChat,
      clearConnectionError,
      clearSessionRecovery,
      retrySync,
      wasSendPrepared,
      clearPendingMessage,
      recoverDeadSession,
      newChat,
      startNewChatWithMessage,
      saveSpokenTurns,
      setQuickTurns,
      bindQuickChat,
    }),
    [
      getActiveStore,
      getActiveChatId,
      getActiveCustomAgent,
      setActiveProjectId,
      setActiveCustomAgent,
      resumeChatFromPush,
      reconnect,
      selectChat,
      clearConnectionError,
      clearSessionRecovery,
      retrySync,
      wasSendPrepared,
      clearPendingMessage,
      recoverDeadSession,
      newChat,
      startNewChatWithMessage,
      saveSpokenTurns,
      setQuickTurns,
      bindQuickChat,
    ],
  );

  return (
    <ChatListContext.Provider value={listValue}>
      <ActiveChatActionsContext.Provider value={activeActionsValue}>
        <ActiveChatContext.Provider value={activeValue}>
          {children}
        </ActiveChatContext.Provider>
      </ActiveChatActionsContext.Provider>
    </ChatListContext.Provider>
  );
}
