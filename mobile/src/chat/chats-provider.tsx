import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Client, SessionStore } from "eve/client";
import { AGENT_URL, getAuthCookie } from "../eve-transport";
import { authedVoid } from "../http";
import { enqueueOnBinding } from "./persist-queue";
import { fetchAllGoals } from "../goals-client";
import { fetchProjects } from "../projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "../query-client";
import { fetchIssues } from "../issues-client";
import { getRemoteAgentSelection, setRemoteAgentSelection } from "../remote-agent-selection";
import {
  cacheHistoryWorkMode,
  queueHistoryEdit,
  readHistory,
  reconcileHistory,
  refreshHistory,
  savedHistory,
  subscribeHistory,
} from "../offline/history";
import { hasStore } from "../offline/store";
import { getEphemeralMode, setEphemeralMode, subscribeEphemeralMode } from "../ephemeral-mode";
import { hasPendingAction } from "../message-projection";
import { setPendingSeedMessage } from "../pending-seed-message";
import {
  clearPendingAttachments,
  chatAttachmentKey,
  PENDING_ATTACHMENTS_DRAFT_KEY,
} from "../pending-attachments";
import { toSpokenTurns, type LiveSpokenDraft, type SpokenTurn } from "../../../lib/chat/spoken-turns";
import type { WorkMode } from "../../../lib/work-mode";
import { chatWorkMode } from "./work-mode";
import {
  createChat,
  deleteChat as deleteChatRequest,
  getChat,
  getChatArchivePage,
  getChatHistory,
  listChats,
  markChatRead,
  renameChat as renameChatRequest,
  saveSpokenTurns as saveSpokenTurnsRequest,
  setChatProject as setChatProjectRequest,
  setChatWorkMode,
  type ActiveChat,
  type ChatListItem,
  type ChatPresence,
  type CustomAgentRef,
} from "../chats-client";
import { releaseObservation } from "./observe-lifecycle";
import { cancelConnectingLateWatch } from "../../../lib/chat/connecting-late";
import { createReconnectController } from "../../../lib/chat/session-reconnect";
import { displayArchive, mergeTranscript } from "../../../lib/chat/transcript";
import {
  archiveHistoryTurns, isHistoryCursor, mergeLegacyScrollback, newScrollbackTurns, nextArchiveCursor,
  type ScrollbackTurn,
} from "../../../lib/chat/archive-scrollback";
import { chatListNeedsPresencePoll } from "../../../lib/chat/presence-poll";
import { useAuth } from "../auth";
import {
  appendChatListPage,
  applyChatListPage,
  applyChatPresence,
  isCurrentGeneration,
} from "./list-reducer";
import { useNetworkStatus } from "../network-status";
import { abandonPrewarm, afterSubmissions, hasUnusedPrewarm, prewarmOnIntent, submissionCount } from "./intent-prewarm";
import { interruptedRequest } from "./session-recovery";
import {
  disposeSessionReconnect,
  pauseSessionReconnect,
  requestSessionReconnect,
} from "./session-reconnect";
import { failedSubmission } from "../send-feedback";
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
  type ChatOpenAnchor,
  type ActiveChatActionsValue,
  type ActiveChatContextValue,
  type ChatListContextValue,
} from "./context-value";
import { runActiveStoreEffect } from "./store-callbacks";

/** A store keeps its own chat identity even while another chat is selected. */
export function ChatsProvider({ children }: { readonly children: ReactNode }) {
  const { signedIn, billingReady, needsSignup } = useAuth();
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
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
  const [freshlyLoaded] = useState(() => new WeakSet<SessionStore>());
  const [pushReads] = useState(() => new Map<string, ReturnType<typeof createReconnectController>>());
  const reconnectReady = useRef(false);
  const activeStoreRef = useRef<SessionStore | null>(null);
  /** Unsubscribe helpers for background working observers (warm transcript sync). */
  const backgroundPresenceUnsubs = useRef(
    new Map<SessionStore, () => void>(),
  );
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [openAnchor, setOpenAnchor] = useState<ChatOpenAnchor | null>(null);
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
  const [transcriptRevision, setTranscriptRevision] = useState(0);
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

  const detachStore = useCallback((candidate: SessionStore) => {
    disposeSessionReconnect(candidate);
    cancelConnectingLateWatch(candidate);
    backgroundPresenceUnsubs.current.get(candidate)?.();
    backgroundPresenceUnsubs.current.delete(candidate);
    const binding = bindings.get(candidate);
    if (binding) {
      releaseObservation(binding);
      if (binding.timer !== null) clearTimeout(binding.timer);
      binding.timer = null;
    }
    abandonPrewarm(candidate);
  }, [bindings]);

  const releaseRetained = useCallback(
    (chatId: string, candidate: SessionStore) => {
      // The LRU rechecks eligibility after the persistence queue drains.
      // Its captured activeStore may no longer be the selected one.
      if (activeStoreRef.current === candidate) return;
      detachStore(candidate);
      releaseRetainedStore(chatId, candidate, bindings, retainedStores);
    },
    [bindings, retainedStores, detachStore],
  );

  const evictRetainedOverflow = useCallback(() => {
    evictRetainedOverflowMap({
      bindings,
      retainedStores,
      get activeStore() { return activeStoreRef.current; },
      release: releaseRetained,
    });
  }, [bindings, retainedStores, releaseRetained]);

  const touchRetained = useCallback(
    (chatId: string, next: SessionStore) => {
      const previous = retainedStores.get(chatId);
      if (previous && previous !== next) detachStore(previous);
      touchRetainedMap({
        chatId,
        next,
        bindings,
        retainedStores,
        evict: evictRetainedOverflow,
      });
    },
    [bindings, retainedStores, evictRetainedOverflow, detachStore],
  );

  const buildStore = useCallback(
    (chat: ActiveChat | null) => {
      const next = buildStoreFromChat({ chat, bindings, touchRetained });
      if (chat) freshlyLoaded.add(next);
      return next;
    },
    [bindings, touchRetained, freshlyLoaded],
  );

  const reloadChats = useCallback(async (options?: { readonly silent?: boolean }) => {
    if (wasOfflineRef.current || historyController.current.signal.aborted) return;
    const silent = options?.silent === true;
    const stamp = ++listGeneration.current;
    const active = activeStoreRef.current;
    const binding = active && bindings.get(active);
    const refreshMode = binding?.id && !binding.builtinSpecialistKey
      ? binding.workMode.captureRefresh() : null;
    if (!silent) setChatsLoading(true);

    try {
      const page = await listChats(null);
      if (!isCurrentGeneration(stamp, listGeneration.current)) return;
      if (refreshMode && active === activeStoreRef.current) {
        refreshMode(page.chats.find((row) => row.id === binding?.id)?.workMode);
      }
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
  }, [bindings]);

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
  const workMode = bindings.get(store)!.workMode;
  const { mode: activeWorkMode, locked } = useSyncExternalStore(
    workMode.subscribe, workMode.getSnapshot, workMode.getSnapshot,
  );
  const workModeLocked = locked || !!savedTranscript || (offline && !!activeChatId);
  const setActiveWorkMode = useCallback(async (mode: WorkMode) => {
    if (activeStoreRef.current !== store || readerRef.current || getRemoteAgentSelection()) return;
    const binding = bindings.get(store)!;
    const id = binding.id;
    if (binding.customAgent || (id && wasOfflineRef.current)) return;
    await binding.workMode.select(mode, id ? async () => {
      await setChatWorkMode(id, mode);
      cacheHistoryWorkMode(id, mode);
      setChats((current) => current.map((row) => row.id === id ? { ...row, workMode: mode } : row));
    } : undefined);
  }, [bindings, store]);
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify), [store]);
  const hasMessages = useSyncExternalStore(subscribe, () =>
    store.snapshot.messages.some((message) => !failedSubmission(message)),
  );
  const hasActiveThread = Boolean(activeChatId || hasMessages || spokenTurns.length || quickTurns.length);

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

  const reconnect = useCallback((source?: SessionStore): Promise<boolean> => {
    const target = source ?? activeStoreRef.current;
    if (!target || !reconnectReady.current || readerRef.current === target) {
      return Promise.resolve(false);
    }
    if (hasUnusedPrewarm(target)) return Promise.resolve(true);
    return requestSessionReconnect(target);
  }, []);

  const recoverDeadSession = useCallback(
    async (source: SessionStore, fromStream = false) => {
      const binding = bindings.get(source);
      const sessionId = source.snapshot.session?.sessionId;
      if (!binding || !sessionId || binding.sessionRecoveryAttempted || activeStoreRef.current !== source) return false;
      binding.inactiveSessionId = sessionId;
      // Drain the old handle's complete lines before resetting line numbers.
      // Another writer may have won or navigation may have happened while saving.
      if (binding.id) await binding.retrySync?.();
      if (activeStoreRef.current !== source || source.snapshot.session?.sessionId !== sessionId ||
          binding.sessionRecoveryAttempted || binding.syncFailed || binding.batch.length ||
          binding.eventIndex !== binding.confirmedNextIndex || binding.workMode.getSnapshot().locked ||
          submissionCount(source) > (fromStream ? 0 : 1)) return false;
      binding.sessionRecoveryAttempted = true;
      binding.interrupted = interruptedRequest(source.snapshot);
      // Keep the old confirmed handle as the compare-and-swap guard, but
      // never feed its events or approvals to the replacement writer.
      // Temporary chats have no persistence queue. Keep their text in memory only.
      const transcript = binding.id ? binding.transcript : displayArchive(
        source.snapshot.events.map((event, eventIndex) => ({ event, eventIndex })),
      ).map(turn => ({ ...turn, id: `temporary:${sessionId}:${turn.id}` }));
      binding.olderMessages = mergeTranscript(binding.olderMessages, transcript);
      binding.transcript = [];
      binding.replayIds = undefined;
      binding.replayThrough = 0;
      binding.catchUpHold = [];
      const error = source.snapshot.error as (Error & { code?: string }) | undefined;
      const credential = (error?.code ?? error?.name) === "session_stranded" && getAuthCookie();
      if (credential) {
        // Only a stranded workflow needs explicit retirement. Pin the old id
        // so late completion cannot end its replacement.
        const client = new Client({ baseUrl: AGENT_URL, auth: { bearer: credential } });
        void client.sessions.attach(sessionId, source.snapshot.session).end().catch(() => {});
      }
      source.newSession();
      releaseObservation(binding);
      binding.hydratedFromIndex = binding.eventIndex;
      binding.acknowledgedLiveCount = 0;
      binding.archivedEvents = [];
      binding.savedEventCount = 0;
      setConnectionError(null);
      setTranscriptRevision((revision) => revision + 1);
      return true;
    },
    [bindings],
  );

  // A reopened writer is immediately readable, but a different device may
  // have replaced its handle. Validate before observing, including on push.
  const attachWriter = useCallback(function attachWriter(target: SessionStore, background = false) {
    return runActiveStoreEffect({
      store: target,
      background,
      onInactive: (source) => { void recoverDeadSession(source, true); },
      canReconnect: (candidate) => {
        if (!reconnectReady.current || candidate === readerRef.current) return false;
        const id = bindings.get(candidate)?.id;
        return id ? retainedStores.get(id) === candidate : activeStoreRef.current === candidate;
      },
      revalidate: async (candidate, current) => {
        const binding = bindings.get(candidate)!;
        const id = binding.id;
        if (!id || freshlyLoaded.delete(candidate)) return true;
        const refreshMode = binding.workMode.captureRefresh();
        const previousRemote = binding.remoteAgentId;
        // A newly accepted handle can still be on the ordered write queue.
        // Don't let the previous server handle win that race.
        const retired = binding.sessionRecoveryAttempted && !candidate.snapshot.session;
        if (!retired && binding.latestSession?.sessionId !== binding.confirmedSession?.sessionId) {
          await binding.queue;
          if (!current()) return false;
        }
        const fresh = await getChat(id);
        if (!current() || !fresh || fresh.id !== id) return false;
        const selected = activeStoreRef.current === candidate && activeChatIdRef.current === id;
        if (fresh.session?.sessionId !== candidate.snapshot.session?.sessionId) {
          // Don't replace a writer underneath a send or discard a local tail.
          if (binding.syncFailed || (retired && fresh.session?.sessionId === binding.confirmedSession?.sessionId)) return false;
          if (binding.workMode.getSnapshot().locked || binding.batch.length ||
              binding.openLine.length || binding.eventIndex !== binding.confirmedNextIndex ||
              submissionCount(candidate) > 0 ||
              (!retired && binding.latestSession?.sessionId !== binding.confirmedSession?.sessionId) ||
              (binding.pendingMessage && candidate.snapshot.status !== "idle")) {
            throw Object.assign(new Error("Waiting for local changes."), { code: "session_not_ready" });
          }
          const pendingUserMessage = binding.pendingMessage ?? fresh.pendingUserMessage;
          const next = buildStore({ ...fresh, pendingUserMessage });
          if (!selected) {
            attachWriter(next, true);
            return false;
          }
          activeStoreRef.current = next;
          setActiveTitle(fresh.title);
          activeProjectIdRef.current = fresh.projectId;
          setActiveProjectIdState(fresh.projectId);
          setPendingMessage(pendingUserMessage);
          setPersistenceError(null);
          setStore(next);
        } else {
          refreshMode(fresh.workMode);
          if (binding.archiveBefore === undefined && isHistoryCursor(fresh.archiveBefore)) {
            binding.archiveBefore = fresh.archiveBefore;
            binding.olderMessages = mergeTranscript(binding.olderMessages, fresh.archive ?? []);
            if (selected) setTranscriptRevision(revision => revision + 1);
          }
          binding.spokenTurns = fresh.spokenTurns;
          binding.quickTurns = fresh.quickTurns;
          binding.customAgent = fresh.customAgent;
          binding.builtinSpecialistKey = fresh.builtinSpecialistKey;
          if (!selected || getRemoteAgentSelection() === previousRemote) {
            binding.remoteAgentId = fresh.remoteAgentId;
          }
        }
        if (!selected) return true;
        if (getRemoteAgentSelection() === previousRemote) setRemoteAgentSelection(fresh.remoteAgentId);
        setSpokenTurns(fresh.spokenTurns);
        setQuickTurns(fresh.quickTurns);
        activeCustomAgentRef.current = fresh.customAgent;
        setActiveCustomAgentState(fresh.customAgent);
        activeBuiltinSpecialistKeyRef.current = fresh.builtinSpecialistKey;
        setActiveBuiltinSpecialistKeyState(fresh.builtinSpecialistKey);
        return current();
      },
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
      setConnectionError,
      reloadChats,
      touchRetained,
      evictRetainedOverflow,
      patchChatPresence,
      markActiveChatRead,
    });
  }, [
    buildStore,
    freshlyLoaded,
    retainedStores,
    reloadChats,
    bindings,
    touchRetained,
    evictRetainedOverflow,
    patchChatPresence,
    markActiveChatRead,
    recoverDeadSession,
  ]);

  // Pausing a retry never sends a control to eve. Keep live deliveries and
  // active turns attached; foreground/online will recheck their handles.
  useEffect(() => {
    const onChange = (next: string | null | undefined, initial = false) => {
      const wasReady = reconnectReady.current;
      const ready = signedIn && !offline && next === "active";
      reconnectReady.current = ready;
      if (!ready) {
        for (const push of pushReads.values()) push.dispose();
        pushReads.clear();
      }
      const active = activeStoreRef.current;
      for (const candidate of new Set([active, ...retainedStores.values()])) {
        if (!candidate) continue;
        if (!ready) {
          pauseSessionReconnect(candidate);
          continue;
        }
        if (wasReady || (initial && !wasOfflineRef.current)) continue;
        if (candidate !== active && candidate.snapshot.status === "idle") continue;
        void reconnect(candidate);
      }
    };
    onChange(AppState.currentState, true);
    const subscription = AppState.addEventListener("change", onChange);
    return () => subscription.remove();
  }, [pushReads, retainedStores, reconnect, signedIn, offline]);

  useEffect(() => {
    if (!signedIn || readerRef.current === store) return;
    return attachWriter(store);
  }, [attachWriter, signedIn, store]);

  const resumeChatFromPush = useCallback(
    (chatId: string) => {
      if (!reconnectReady.current || pushReads.has(chatId)) return;
      const candidate =
        (activeChatIdRef.current === chatId
          ? activeStoreRef.current
          : null) ??
        retainedStores.get(chatId) ??
        null;
      if (candidate) {
        void reconnect(candidate);
        return;
      }
      // Evicted store: hydrate so presence / HITL can resume without opening.
      let fresh: ActiveChat | null = null;
      const push = createReconnectController({
        eligible: () => reconnectReady.current && !retainedStores.has(chatId) &&
          activeChatIdRef.current !== chatId,
        resume: async () => { fresh = await getChat(chatId); },
        onSuccess: () => {
          if (fresh?.session && fresh.id === chatId) attachWriter(buildStore(fresh), true);
        },
      });
      pushReads.set(chatId, push);
      void push.request().finally(() => {
        if (pushReads.get(chatId) === push) pushReads.delete(chatId);
      });
    },
    [retainedStores, reconnect, buildStore, attachWriter, pushReads],
  );

  const selectChat = useCallback(
    async (
      chatId: string,
      options?: {
        readonly openAnchor?: ChatOpenAnchor;
      },
    ): Promise<boolean> => {
      const requestedOpenAnchor =
        options?.openAnchor && options.openAnchor.chatId === chatId
          ? options.openAnchor
          : { chatId, mode: "latest" as const, lastReadAt: null };
      pushReads.get(chatId)?.dispose();
      pushReads.delete(chatId);
      setEphemeralMode(false);
      const generation = ++selectionGeneration.current;
      const openSaved = () => {
        const saved = readHistory(chatId);
        if (!saved) return false;
        // The archive has no runtime cursor, authorizations, or pending sends.
        // Its empty placeholder never enters the writer LRU or receives callbacks.
        const reader = buildStore(null);
        bindings.get(reader)!.workMode.captureRefresh()(chatWorkMode(saved.row));
        readerRef.current = reader;
        activeStoreRef.current = reader;
        activeChatIdRef.current = chatId;
        setActiveChatId(chatId);
        setOpenAnchor(requestedOpenAnchor);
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
        return true;
      };
      if (chatId === activeChatIdRef.current && (!readerRef.current || offline)) {
        const active = activeStoreRef.current;
        // Specialist threads open on Home with the thread visible.
        setOpenAnchor(requestedOpenAnchor);
        if (offline) return true;
        if (active) void reconnect(active);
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
        setOpenAnchor(requestedOpenAnchor);
        setActiveTitle(binding.title);
        activeProjectIdRef.current = binding.projectId;
        setActiveProjectIdState(binding.projectId);
        activeCustomAgentRef.current = binding.customAgent;
        setActiveCustomAgentState(binding.customAgent);
        activeBuiltinSpecialistKeyRef.current = binding.builtinSpecialistKey;
        setActiveBuiltinSpecialistKeyState(binding.builtinSpecialistKey);
        setRemoteAgentSelection(binding.remoteAgentId);
        // The receipt or a new consumption clears the marker on this binding.
        // An earlier turn's delivery cannot confirm the pending follow-up.
        setPendingMessage(binding.pendingMessage);
        setSpokenTurns(binding.spokenTurns);
        setQuickTurns(binding.quickTurns);
        setPersistenceError(binding.syncFailed ? "Save failed" : null);
        touchRetained(chatId, retained);
        setStore(retained);
        pruneIdleStore(prior);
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
        // The server reconciles the marker against its creation time. Offer
        // any remaining draft for review; never replay it automatically.
        const prior = activeStoreRef.current;
        activeStoreRef.current = nextStore;
        activeChatIdRef.current = chat.id;
        setActiveChatId(chat.id);
        setOpenAnchor(requestedOpenAnchor);
        setActiveTitle(chat.title);
        activeProjectIdRef.current = chat.projectId ?? null;
        setActiveProjectIdState(chat.projectId ?? null);
        activeCustomAgentRef.current = chat.customAgent ?? null;
        setActiveCustomAgentState(chat.customAgent ?? null);
        activeBuiltinSpecialistKeyRef.current =
          chat.builtinSpecialistKey ?? null;
        setActiveBuiltinSpecialistKeyState(chat.builtinSpecialistKey ?? null);
        setRemoteAgentSelection(chat.remoteAgentId ?? null);
        setPendingMessage(chat.pendingUserMessage ?? null);
        setSpokenTurns(chat.spokenTurns ?? []);
        setQuickTurns(chat.quickTurns ?? []);
        setPersistenceError(null);
        setStore(nextStore);
        pruneIdleStore(prior);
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
      reconnect,
      pushReads,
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
    setOpenAnchor(null);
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
    // Do this synchronously: the composer's new-chat reset must not restore the
    // drafts that were just discarded.
    clearPendingAttachments(chatAttachmentKey(priorChatId));
    clearPendingAttachments(PENDING_ATTACHMENTS_DRAFT_KEY);
    const nextStore = buildStore(null);
    const prior = activeStoreRef.current;
    activeStoreRef.current = nextStore;
    setStore(nextStore);
    pruneIdleStore(prior);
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
        const { result: { chat: created } } = await binding.workMode.prepare(async (mode) => ({
          chat: await createChat(undefined, projectId, undefined, {
            builtinSpecialistKey:
              binding.builtinSpecialistKey ??
              activeBuiltinSpecialistKeyRef.current,
            workMode: binding.customAgent || getRemoteAgentSelection() ? undefined : mode,
          }),
        }));
        chatId = created.id;
        binding.id = created.id;
        binding.projectId = created.projectId ?? projectId;
        binding.title = created.title;
        if (created.builtinSpecialistKey) {
          binding.builtinSpecialistKey = created.builtinSpecialistKey;
        }
        if (activeStoreRef.current === store) {
          activeChatIdRef.current = created.id;
          setActiveChatId(created.id);
          setActiveTitle(created.title);
          activeProjectIdRef.current = binding.projectId;
          setActiveProjectIdState(binding.projectId);
        }
        if (!binding.builtinSpecialistKey) {
          setChats((current) => [
            {
              ...created,
              mode: "quick" as const,
              waitingForInput: false,
              presence: "idle" as const,
            },
            ...current.filter((chat) => chat.id !== created.id),
          ]);
        }
        touchRetained(created.id, store);
      }

      const saved = await saveSpokenTurnsRequest(chatId, drafts);
      binding.spokenTurns = saved;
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
      pushReads.get(chatId)?.dispose();
      pushReads.delete(chatId);
      if (retained) {
        detachStore(retained);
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
    [detachStore, newChat, retainedStores, queryClient, pushReads],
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

  const readOlderTranscript = useCallback(
    (source: SessionStore) => {
      const binding = bindings.get(source);
      return {
        messages: binding?.olderMessages ?? [],
        interrupted: binding?.interrupted,
        replayIds: binding?.replayIds,
        hasOlder: isHistoryCursor(binding?.archiveBefore) ||
          Boolean(binding?.hasOlder && isHistoryCursor(binding.historyBeforeIndex)),
        loading: binding?.olderLoading ?? false,
      };
    },
    [bindings],
  );

  const loadOlderMessages = useCallback(async (source: SessionStore) => {
    if (source !== activeStoreRef.current) return;
    const binding = bindings.get(source);
    if (!binding?.id || binding.olderLoading) return;
    const chatId = binding.id;
    const current = () => source === activeStoreRef.current && bindings.get(source) === binding;
    binding.olderLoading = true;
    setTranscriptRevision((revision) => revision + 1);
    try {
      for (let skips = 0; skips < 4; skips += 1) {
        const archiveBefore = binding.archiveBefore;
        const historyBefore = binding.historyBeforeIndex;
        let rows: readonly ScrollbackTurn[];
        const fromArchive = isHistoryCursor(archiveBefore);
        if (fromArchive) {
          const page = await getChatArchivePage(chatId, archiveBefore);
          if (!current()) return;
          binding.archiveBefore = page ? nextArchiveCursor(page, archiveBefore) : null;
          rows = page ? archiveHistoryTurns(page) : [];
        } else if (binding.hasOlder && isHistoryCursor(historyBefore)) {
          const page = await getChatHistory(chatId, historyBefore);
          if (!current()) return;
          const cursor = page?.nextBeforeIndex;
          binding.hasOlder = Boolean(page?.hasOlder && isHistoryCursor(cursor) && cursor < historyBefore);
          if (binding.hasOlder && cursor != null) binding.historyBeforeIndex = cursor;
          rows = page?.turns ?? (page ? displayArchive(page.events.map((event, i) => ({
            event, eventIndex: (cursor ?? historyBefore - page.events.length) + i,
          }))) : []);
        } else {
          break;
        }
        const fresh = newScrollbackTurns(rows, binding.olderMessages);
        if (fresh.length) {
          binding.olderMessages = fromArchive
            ? [...fresh, ...binding.olderMessages]
            : mergeLegacyScrollback(fresh, binding.olderMessages);
          break;
        }
      }
    } catch {
      // A later scroll retries. The live tail stays put.
    } finally {
      binding.olderLoading = false;
      setTranscriptRevision((revision) => revision + 1);
    }
  }, [bindings]);

  const clearSessionRecovery = useCallback(
    (source: SessionStore) => {
      const binding = bindings.get(source);
      if (binding) {
        binding.sessionRecoveryAttempted = false;
        binding.inactiveSessionId = undefined;
        if (binding.interrupted) {
          binding.interrupted = undefined;
          setTranscriptRevision((revision) => revision + 1);
        }
      }
    },
    [bindings],
  );

  const clearConnectionError = useCallback(() => {
    setConnectionError(null);
  }, []);

  const retrySync = useCallback(async () => {
    const binding = bindings.get(store);
    await binding?.retrySync?.();
    const id = binding?.inactiveSessionId;
    if (!id || binding?.syncFailed) return;
    afterSubmissions(store, () => {
      if (store.snapshot.session?.sessionId === id) void recoverDeadSession(store, true);
    });
  }, [store, bindings, recoverDeadSession]);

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
    let wasBusy = store.snapshot.status === "busy";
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
      if (wasBusy && !busy && !waiting && !store.snapshot.error &&
          activeStoreRef.current === store && reconnectReady.current) {
        void markChatRead(chatId).catch(() => {});
      }
      wasBusy = status === "busy";
      patchChatPresence(chatId, presence);
    };
    syncPresence();
    return store.subscribe(syncPresence);
  }, [store, activeChatId, patchChatPresence]);

  const detachAllStores = useCallback(() => {
    reconnectReady.current = false;
    for (const push of pushReads.values()) push.dispose();
    pushReads.clear();
    for (const candidate of new Set([
      ...retainedStores.values(), ...backgroundPresenceUnsubs.current.keys(), activeStoreRef.current,
    ])) {
      if (candidate) detachStore(candidate);
    }
    retainedStores.clear();
  }, [detachStore, retainedStores, pushReads]);

  const prewarmOnTyping = useCallback((source: SessionStore) => {
    const credential = getAuthCookie();
    const binding = bindings.get(source);
    if (!signedIn || !credential || offline || !billingReady || needsSignup ||
        AppState.currentState !== "active" || getEphemeralMode() ||
        activeStoreRef.current !== source || readerRef.current === source ||
        !binding || binding.pendingMessage || binding.sessionRecoveryAttempted) return;
    const baseUrl = AGENT_URL;
    prewarmOnIntent(source, async (session) => {
      if (credential !== getAuthCookie() || baseUrl !== AGENT_URL) return;
      const client = new Client({ baseUrl, auth: { bearer: credential } });
      await client.sessions.attach(session.sessionId, session).end();
    });
  }, [bindings, signedIn, offline, billingReady, needsSignup]);

  useEffect(() => {
    if (!signedIn || offline || !billingReady || needsSignup) abandonPrewarm(store);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") abandonPrewarm(store);
    });
    const unsubscribe = subscribeEphemeralMode(() => {
      if (getEphemeralMode()) abandonPrewarm(store);
    });
    return () => {
      sub.remove();
      unsubscribe();
    };
  }, [store, signedIn, offline, billingReady, needsSignup]);

  // Defer secondary lists so cold-launch chat loading gets uncontested bandwidth.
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
    if (readerRef.current && activeChatIdRef.current) {
      void selectChat(activeChatIdRef.current);
    }
  }, [offline, signedIn, reloadChats, selectChat]);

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
      deleteChat,
      renameChat,
      setChatProject,
    ],
  );

  const activeValue = useMemo(
    (): ActiveChatContextValue => ({
      store,
      hasActiveThread,
      prewarmOnTyping,
      getActiveStore,
      getActiveChatId,
      getActiveCustomAgent,
      activeChatId,
      openAnchor,
      activeProjectId,
      setActiveProjectId,
      activeCustomAgent,
      setActiveCustomAgent,
      activeBuiltinSpecialistKey,
      activeWorkMode,
      workModeLocked,
      setActiveWorkMode,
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
      transcriptRevision,
      readOlderTranscript,
      loadOlderMessages,
      newChat,
      startNewChatWithMessage,
      savedTranscript,
      spokenTurns,
      saveSpokenTurns,
      quickTurns,
    }),
    [
      store,
      hasActiveThread,
      prewarmOnTyping,
      getActiveStore,
      getActiveChatId,
      getActiveCustomAgent,
      activeChatId,
      openAnchor,
      activeProjectId,
      setActiveProjectId,
      activeCustomAgent,
      setActiveCustomAgent,
      activeBuiltinSpecialistKey,
      activeWorkMode,
      workModeLocked,
      setActiveWorkMode,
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
      transcriptRevision,
      readOlderTranscript,
      loadOlderMessages,
      newChat,
      startNewChatWithMessage,
      savedTranscript,
      spokenTurns,
      saveSpokenTurns,
      quickTurns,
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
