import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { SessionStore } from "eve/client";
import { mergeEventsForSnapshot } from "../../../lib/chat/eve-session-recovery";
import { planTurnPersist } from "../../../lib/chat/persist-turn";
import { persistWithRetry } from "../../../lib/chat/persistence-retry";
import {
  beginConnectingLateWatch,
  cancelConnectingLateWatch,
  noteConnectingFirstSignal,
} from "../../../lib/chat/connecting-late";
import { waitingLabelForText } from "../../../lib/pearl-lane";
import { resetWaitingLabel, setWaitingLabel } from "../../../lib/waiting-label";
import { projectIdFromSendMessage } from "../../../lib/chat/project-mentions";
import {
  appendChatEvents,
  attachChatToProject,
  checkSendLimit,
  createChat,
  markPendingChatMessage,
  saveChatSession,
  saveChatSnapshot,
  type ChatListItem,
  type ChatPresence,
  type CustomAgentRef,
} from "../chats-client";
import {
  getRemoteAgentSelection,
  setRemoteAgentSelection,
} from "../remote-agent-selection";
import { getEphemeralMode } from "../ephemeral-mode";
import { setChatRemoteAgent } from "../connected-agents-client";
import { beginStreamTrace, traceStream } from "../stream-trace";
import {
  absorbContentDelta,
  clearLiveReplyText,
  flushLiveReplyPublish,
} from "../live-reply-text";
import { hasPendingAction, pendingMessageLabel } from "../message-projection";
import {
  ensureObservation,
  syncObservationToView,
} from "./observe-lifecycle";
import { enrichPrepareSendPayload } from "./prepare-send";
import { applyChatMeta } from "./list-reducer";
import { traceSend, type ChatBinding } from "./binding";
import { enqueueOnBinding } from "./persist-queue";
import {
  applyCatchUpFlush,
  routeCatchUpDelta,
  shouldClearCatchUpOnEvent,
  shouldKeepBackgroundSubscription,
} from "./catch-up";
import { eventsMayChangeWait } from "./presence-sync";
import type { SpokenTurn } from "../../../lib/chat/spoken-turns";

export type ActiveStoreEffectDeps = {
  readonly store: SessionStore;
  readonly bindings: WeakMap<SessionStore, ChatBinding>;
  readonly activeStoreRef: MutableRefObject<SessionStore | null>;
  readonly activeChatIdRef: MutableRefObject<string | null>;
  readonly activeProjectIdRef: MutableRefObject<string | null>;
  readonly activeCustomAgentRef: MutableRefObject<CustomAgentRef | null>;
  readonly backgroundPresenceUnsubs: MutableRefObject<
    Map<SessionStore, () => void>
  >;
  readonly setPersistenceError: Dispatch<SetStateAction<string | null>>;
  readonly setPendingMessage: Dispatch<SetStateAction<string | null>>;
  readonly setActiveTitle: Dispatch<SetStateAction<string>>;
  readonly setChats: Dispatch<SetStateAction<readonly ChatListItem[]>>;
  readonly setActiveChatId: Dispatch<SetStateAction<string | null>>;
  readonly setActiveProjectIdState: Dispatch<SetStateAction<string | null>>;
  readonly setSpokenTurns: Dispatch<SetStateAction<readonly SpokenTurn[]>>;
  readonly setQuickTurns: Dispatch<SetStateAction<readonly SpokenTurn[]>>;
  readonly setConnectionError: Dispatch<SetStateAction<string | null>>;
  readonly reloadChats: (options?: { readonly silent?: boolean }) => Promise<void>;
  readonly touchRetained: (chatId: string, store: SessionStore) => void;
  readonly evictRetainedOverflow: () => void;
  readonly patchChatPresence: (
    chatId: string,
    presence: ChatPresence,
    updatedAt?: string,
  ) => void;
  readonly markActiveChatRead: (chatId: string) => void;
};

/**
 * Mount store callbacks, resume-on-attach, and background presence observers.
 * Returns the effect cleanup for the active React-mounted store.
 */
export function runActiveStoreEffect(deps: ActiveStoreEffectDeps): () => void {
  const {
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
  } = deps;

  const binding = bindings.get(store)!;
  activeStoreRef.current = store;
  const markSaveFailed = () => {
    binding.syncFailed = true;
    if (activeStoreRef.current === store) setPersistenceError("Save failed");
  };
  const clearSaveFailed = () => {
    binding.syncFailed = false;
    if (activeStoreRef.current === store) setPersistenceError(null);
  };
  const applyTitle = (id: string, title: string | undefined) => {
    if (!title) return;
    binding.title = title;
    if (activeChatIdRef.current === id) {
      setActiveTitle(title);
    }
    setChats((current) =>
      applyChatMeta(current, id, {
        title,
        updatedAt: new Date().toISOString(),
      }),
    );
  };
  const flush = () => {
    if (binding.timer) clearTimeout(binding.timer);
    binding.timer = null;
    const batch = binding.batch.splice(0);
    if (binding.id && batch.length > 0) {
      const id = binding.id;
      enqueueOnBinding(binding, async () => {
        try {
          await persistWithRetry(() => appendChatEvents(id, batch));
          const last = batch[batch.length - 1]!.eventIndex;
          binding.confirmedNextIndex = Math.max(
            binding.confirmedNextIndex,
            last + 1,
          );
          clearSaveFailed();
        } catch (cause) {
          binding.batch = [...batch, ...binding.batch];
          markSaveFailed();
          throw cause;
        }
      });
    }
  };

  ensureObservation(binding, () => store.observe());
  const syncObs = () =>
    syncObservationToView(binding, store.snapshot.view, () => store.observe());
  store.setCallbacks({
    onEvent: (event) => {
      if (event.type === "content.delta") {
        const data = event.data as {
          readonly delta?: unknown;
          readonly partId?: unknown;
          readonly kind?: unknown;
        };
        const delta = data.delta;
        if (typeof delta === "string") {
          traceStream("delta", delta.length);
          if (delta.length > 0) {
            noteConnectingFirstSignal(store);
          }
          if (typeof data.partId === "string") {
            const kind =
              typeof data.kind === "string" ? data.kind : undefined;
            const turnId =
              typeof event.scope?.turnId === "string"
                ? event.scope.turnId
                : undefined;
            const route = routeCatchUpDelta({
              status: store.snapshot.status,
              kind,
            });
            const absorbed = absorbContentDelta(store, route.kind, {
              turnId,
              partId: data.partId,
              kind,
              delta,
            });
            if (absorbed === "hold") {
              binding.catchUpHold.push({
                turnId,
                partId: data.partId,
                kind,
                delta,
              });
            }
          }
        }
      } else if (
        event.type === "content.completed" ||
        event.type.startsWith("call.") ||
        event.type === "interaction.opened" ||
        event.type === "turn.started" ||
        event.type === "model.started" ||
        event.type === "context.started" ||
        event.type === "delivery.consumed"
      ) {
        // Any server ack or stream event proves transport is live — clear
        // the stalled-connection watch immediately.
        noteConnectingFirstSignal(store);
        // Structural — flush coalesced text so tools / new parts paint now.
        flushLiveReplyPublish(store);
      } else if (event.type === "turn.settled") {
        const outcome =
          typeof (event.data as { outcome?: unknown }).outcome === "string"
            ? (event.data as { outcome: string }).outcome
            : undefined;
        flushLiveReplyPublish(store);
        cancelConnectingLateWatch(store);
        resetWaitingLabel(store);
        if (shouldClearCatchUpOnEvent({ type: event.type, outcome })) {
          binding.catchUpHold = [];
          clearLiveReplyText(store);
        }
        syncObs();
        traceStream("settled");
      } else if (event.type === "session.ended") {
        flushLiveReplyPublish(store);
        cancelConnectingLateWatch(store);
        resetWaitingLabel(store);
        binding.catchUpHold = [];
        clearLiveReplyText(store);
        syncObs();
      }
      if (!binding.id) return;
      binding.batch.push({ event, eventIndex: binding.eventIndex++ });
      if (event.type === "delivery.consumed") {
        traceSend(binding, "eve accepted");
        binding.pendingMessage = null;
        if (activeStoreRef.current === store) setPendingMessage(null);
      }
      if (binding.batch.length >= 20) flush();
      else if (!binding.timer) binding.timer = setTimeout(flush, 250);
    },
    onSessionChange: (session) => {
      flush();
      if (binding.id && session) {
        const id = binding.id;
        enqueueOnBinding(binding, async () => {
          await persistWithRetry(async () => {
            await saveChatSession(id, session);
          });
        });
      }
    },
    onFinish: (snapshot) => {
      syncObs();
      flush();
      if (binding.pendingMessage && activeStoreRef.current === store) {
        setPendingMessage(binding.pendingMessage);
      }
      if (!binding.id || binding.pendingMessage) return;
      const id = binding.id;
      const plan = planTurnPersist({
        archived: binding.archivedEvents,
        live: snapshot.events,
        hydratedFromIndex: binding.hydratedFromIndex,
        confirmedNextIndex: binding.confirmedNextIndex,
        savedEventCount: binding.savedEventCount,
        session: snapshot.session,
      });
      if (plan.kind === "noop") {
        evictRetainedOverflow();
        return;
      }
      enqueueOnBinding(binding, async () => {
        try {
          if (plan.kind === "append") {
            const saved = await persistWithRetry(() =>
              appendChatEvents(id, plan.events, {
                session: plan.session,
                ...(plan.firstUserText
                  ? { upgradeTitleFrom: plan.firstUserText }
                  : {}),
              }),
            );
            if (plan.events.length > 0) {
              binding.confirmedNextIndex = Math.max(
                binding.confirmedNextIndex,
                plan.confirmedNextIndex,
              );
              binding.eventIndex = Math.max(
                binding.eventIndex,
                plan.confirmedNextIndex,
              );
            }
            binding.archivedEvents = [
              ...mergeEventsForSnapshot(
                binding.archivedEvents,
                snapshot.events,
              ),
            ];
            binding.savedEventCount = plan.savedEventCount;
            applyTitle(id, saved.title);
            traceSend(binding, "append saved");
          } else {
            const saved = await persistWithRetry(() =>
              saveChatSnapshot(id, plan.events, plan.session),
            );
            binding.archivedEvents = [...plan.events];
            binding.savedEventCount = plan.savedEventCount;
            binding.confirmedNextIndex = plan.confirmedNextIndex;
            binding.eventIndex = Math.max(
              binding.eventIndex,
              plan.confirmedNextIndex,
            );
            binding.hydratedFromIndex = 0;
            applyTitle(id, saved.title);
            traceSend(binding, "snapshot saved");
          }
          clearSaveFailed();
          void reloadChats({ silent: true });
          evictRetainedOverflow();
        } catch (cause) {
          if (plan.kind === "append" && plan.events.length > 0) {
            binding.batch = [...plan.events, ...binding.batch];
          }
          markSaveFailed();
          throw cause;
        }
      });
    },
    onError: (_error) => {
      if (activeStoreRef.current === store && binding.pendingMessage) {
        setPendingMessage(binding.pendingMessage);
      }
      const now = Date.now();
      if (now - binding.streamResumeAt < 5_000) {
        if (activeStoreRef.current === store) {
          setConnectionError("Lost the connection to Pearl.");
        }
        return;
      }
      binding.streamResumeAt = now;
      if (store.snapshot.status === "resuming") return;
      void store.resume().then(
        () => {
          if (activeStoreRef.current === store) {
            applyCatchUpFlush(store, binding);
            setConnectionError(null);
          }
        },
        (_cause: unknown) => {
          if (activeStoreRef.current === store) {
            setConnectionError("Lost the connection to Pearl.");
          }
        },
      );
    },
    prepareSend: async (input) => {
      binding.sendPrepared = false;
      binding.sendStartedAt = performance.now();
      beginStreamTrace("send");
      ensureObservation(binding, () => store.observe());
      const message = pendingMessageLabel(input.message);
      if (message && activeStoreRef.current === store) {
        setWaitingLabel(waitingLabelForText(message), store);
      }
      const projectId = projectIdFromSendMessage({
        chatProjectId: binding.projectId ?? activeProjectIdRef.current ?? null,
        messageText: message,
      });
      if (
        projectId &&
        !binding.projectId &&
        activeStoreRef.current === store &&
        activeProjectIdRef.current !== projectId
      ) {
        activeProjectIdRef.current = projectId;
        setActiveProjectIdState(projectId);
      }

      const limitPromise = checkSendLimit(
        message ? { message } : undefined,
      );

      if (!binding.id && getEphemeralMode()) {
        const limit = await limitPromise;
        if (!limit.allowed) {
          cancelConnectingLateWatch(store);
          throw new Error(
            `${limit.message} Retry in ${limit.retryAfter}s.`,
          );
        }
        if (activeStoreRef.current === store) {
          setActiveTitle("Temporary chat");
        }
      } else if (!binding.id) {
        const [created, limit] = await Promise.all([
          createChat(message || undefined, projectId, undefined, {
            builtinSpecialistKey: binding.builtinSpecialistKey ?? null,
          }),
          limitPromise,
        ]);
        if (!limit.allowed) {
          cancelConnectingLateWatch(store);
          throw new Error(
            `${limit.message} Retry in ${limit.retryAfter}s.`,
          );
        }
        binding.id = created.id;
        binding.projectId = created.projectId ?? projectId;
        const remoteAgentId = getRemoteAgentSelection();
        binding.remoteAgentId = remoteAgentId;
        if (remoteAgentId) {
          const bindRemote = () =>
            setChatRemoteAgent(created.id, remoteAgentId);
          void bindRemote().catch(() => {
            void bindRemote().catch(() => {});
          });
        }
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
              projectId: binding.projectId,
              remoteAgentId,
              waitingForInput: false,
              presence: "working" as const,
              mode: "durable" as const,
            },
            ...current.filter((chat) => chat.id !== created.id),
          ]);
        }
      } else {
        const limit = await limitPromise;
        if (!limit.allowed) {
          cancelConnectingLateWatch(store);
          throw new Error(
            `${limit.message} Retry in ${limit.retryAfter}s.`,
          );
        }
        if (projectId && !binding.projectId) {
          const chatId = binding.id;
          void attachChatToProject(chatId, projectId).then(() => {
            binding.projectId = projectId;
            if (activeStoreRef.current === store) {
              activeProjectIdRef.current = projectId;
              setActiveProjectIdState(projectId);
            }
          });
        }
        if (message) {
          const chatId = binding.id;
          const mark = binding.queue
            .catch(() => undefined)
            .then(() => markPendingChatMessage(chatId, message))
            .catch(() => {});
          void mark;
        }
      }
      binding.pendingMessage = message || null;
      if (message && activeStoreRef.current === store) {
        setSpokenTurns([]);
        setQuickTurns([]);
      }
      traceSend(binding, "pending marker saved");
      if (binding.id) touchRetained(binding.id, store);
      try {
        const payload = await enrichPrepareSendPayload(input, {
          checkSendLimit,
          sendLimitAlreadyChecked: true,
          projectId: binding.projectId ?? projectId,
          chatId: binding.id,
          customAgentId:
            binding.customAgent?.id ??
            activeCustomAgentRef.current?.id ??
            null,
          builtinSpecialistKey: binding.builtinSpecialistKey ?? null,
        });
        binding.sendPrepared = true;
        // Start the stalled-connection watch right as we hand off to eve's
        // network transport (not before local createChat/limit/enrichment).
        beginConnectingLateWatch(undefined, undefined, store);
        return payload;
      } catch (cause) {
        cancelConnectingLateWatch(store);
        throw cause;
      }
    },
  });

  const priorBackground = backgroundPresenceUnsubs.current.get(store);
  if (priorBackground) {
    priorBackground();
    backgroundPresenceUnsubs.current.delete(store);
  }

  if (store.snapshot.session) {
    ensureObservation(binding, () => store.observe());
    void store.resume().then(
      () => {
        if (activeStoreRef.current !== store) return;
        applyCatchUpFlush(store, binding);
        syncObs();
        if (binding.id && activeChatIdRef.current === binding.id) {
          markActiveChatRead(binding.id);
        }
      },
      () => {
        if (
          activeStoreRef.current === store &&
          binding.id &&
          activeChatIdRef.current === binding.id
        ) {
          markActiveChatRead(binding.id);
        }
      },
    );
  } else if (binding.id && activeChatIdRef.current === binding.id) {
    markActiveChatRead(binding.id);
  }

  return () => {
    flush();
    const stillWorking = shouldKeepBackgroundSubscription({
      status: store.snapshot.status,
      pendingMessage: Boolean(binding.pendingMessage),
    });
    if (stillWorking) {
      let lastWaiting = hasPendingAction(store.snapshot);
      let lastStatus = store.snapshot.status;
      let lastEvents = store.snapshot.events;
      const stopBackground = store.subscribe(() => {
        if (activeStoreRef.current === store) return;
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
        const chatId = binding.id;
        if (chatId) {
          patchChatPresence(
            chatId,
            waiting ? "waiting" : status === "busy" ? "working" : "idle",
          );
        }
        if (busy && !waiting) return;
        if (binding.timer) {
          clearTimeout(binding.timer);
          binding.timer = null;
        }
        const batch = binding.batch.splice(0);
        if (binding.id && batch.length > 0) {
          const id = binding.id;
          enqueueOnBinding(binding, async () => {
            try {
              await persistWithRetry(async () => {
                await appendChatEvents(id, batch);
              });
              const last = batch[batch.length - 1]!.eventIndex;
              binding.confirmedNextIndex = Math.max(
                binding.confirmedNextIndex,
                last + 1,
              );
              clearSaveFailed();
            } catch (cause) {
              binding.batch = [...batch, ...binding.batch];
              markSaveFailed();
              throw cause;
            }
          });
        }
        binding.stopObserving?.();
        binding.stopObserving = null;
        backgroundPresenceUnsubs.current.delete(store);
        stopBackground();
      });
      backgroundPresenceUnsubs.current.set(store, stopBackground);
      return;
    }
    binding.stopObserving?.();
    binding.stopObserving = null;
  };
}