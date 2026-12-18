import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type {
  ClientSessionState,
  SessionStore,
  SessionStoreSnapshot,
} from "eve/client";
import { activeTurn } from "eve/events";
import { discardLiveReplyLine, trackLiveReplyLine } from "../../../lib/chat/live-reply-text";
import { isTransportError } from "../../../lib/chat/session-reconnect";
import { isEveSessionInactive } from "../../../lib/chat/eve-session-recovery";
import { persistWithRetry } from "../../../lib/chat/persistence-retry";
import { historyEventTurns } from "../../../lib/chat/offline-history";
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
  checkSendLimit,
  prepareChatSend,
  saveChatSnapshot,
  type ChatListItem,
  type ChatPresence,
  type CustomAgentRef,
} from "../chats-client";
import { getRemoteAgentSelection } from "../remote-agent-selection";
import { getEphemeralMode } from "../ephemeral-mode";
import { buildTurnClientContext } from "../turn-client-context";
import { setChatRemoteAgent } from "../connected-agents-client";
import {
  beginLiveTrace,
  finishLiveTrace,
  traceLiveDelta,
  traceLiveStage,
  traceLiveSync,
  traceLiveTick,
} from "../stream-trace";
import {
  absorbContentDelta,
  clearLiveReplyText,
  flushLiveReplyPublish,
  getLiveReplyVersion,
} from "../live-reply-text";
import { hasPendingAction } from "../message-projection";
import {
  ensureObservation,
  releaseObservation,
  syncObservationToView,
} from "./observe-lifecycle";
import { enrichPrepareSendPayload } from "./prepare-send";
import { SendDenied, preparationMessage, preparationTarget } from "./send-request";
import { abandonPrewarm, afterSubmissions, claimPrewarm, hasUnusedPrewarm, pendingPrewarm } from "./intent-prewarm";
import { inactiveWriter } from "./session-recovery";
import { applyChatMeta } from "./list-reducer";
import { planBindingFinish, traceSend, type ChatBinding } from "./binding";
import { bindSessionReconnect } from "./session-reconnect";
import { enqueueOnBinding } from "./persist-queue";
import {
  applyCatchUpFlush,
  routeCatchUpDelta,
  shouldClearCatchUpOnEvent,
  shouldKeepBackgroundSubscription,
} from "./catch-up";
import { eventsMayChangeWait } from "./presence-sync";

// A live retained stream may change React owners halfway through a line.
const heldBeforeLine = new WeakMap<ChatBinding, { hold: ChatBinding["catchUpHold"]; length: number }>();

function sessionChanged(
  previous: ClientSessionState | undefined,
  next: ClientSessionState,
): boolean {
  return (
    previous?.sessionId !== next.sessionId ||
    next.streamIndex > previous.streamIndex ||
    (next.streamIndex === previous.streamIndex && next.inbox !== previous.inbox)
  );
}

export type ActiveStoreEffectDeps = {
  readonly store: SessionStore;
  readonly background?: boolean;
  readonly onInactive?: (store: SessionStore) => void;
  readonly canReconnect?: (store: SessionStore) => boolean;
  readonly revalidate?: (store: SessionStore, current: () => boolean) => Promise<boolean>;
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
    reloadChats,
    touchRetained,
    evictRetainedOverflow,
    patchChatPresence,
    markActiveChatRead,
  } = deps;

  const binding = bindings.get(store)!;
  if (!deps.background) activeStoreRef.current = store;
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
  const flush = (finish?: SessionStoreSnapshot) => {
    if (binding.timer !== null) clearTimeout(binding.timer);
    binding.timer = null;
    const id = binding.id;
    if (!id) return;

    // Capture a matching line boundary now, but plan against confirmed writes
    // only when this job runs. A failed prefix stays ahead of every later cursor.
    const through = binding.eventIndex;
    const cursor = binding.latestSession;
    const generation = binding.transcript;
    binding.queuedNextIndex = through;
    enqueueOnBinding(binding, async () => {
      // A foreground retry on this queue can already have saved a later snapshot.
      if (through < binding.confirmedNextIndex) return;
      const turn = generation === binding.transcript && finish
        ? planBindingFinish(binding, finish.events, cursor) : undefined;
      const plan = turn?.plan;
      // Snapshots replace the stored session (undefined would clear it).
      const session =
        plan?.kind === "snapshot" ||
        (cursor && sessionChanged(binding.confirmedSession, cursor))
          ? cursor
          : undefined;
      const nextBatch = binding.batch.findIndex(row => row.eventIndex >= through);
      const batch = binding.batch.slice(0, nextBatch < 0 ? undefined : nextBatch);
      try {
        if (plan?.kind === "snapshot") {
          const saved = await persistWithRetry(() => {
            traceLiveSync(store, plan.events.length, Boolean(session));
            return saveChatSnapshot(id, plan.events, session);
          });
          binding.confirmedNextIndex = plan.confirmedNextIndex;
          binding.acknowledgedLiveCount = plan.savedEventCount;
          binding.hydratedFromIndex = 0;
          applyTitle(id, saved.title);
          traceSend(binding, "snapshot saved");
        } else {
          // Absolute indices assigned on receipt also cover repaired/truncated
          // hydration, where the local array length can differ from the DB.
          const count = through - binding.confirmedNextIndex;
          const rows =
            plan?.kind === "append" && (!batch.length || batch.length < count)
              ? plan.events
              : batch;
          // Only a complete turn plan can safely fill a missing prefix.
          if (rows.length < count) throw new Error("Incomplete chat event batch");
          const upgradeTitleFrom = plan?.kind === "append" && plan.firstUserText;
          if (rows.length || session || upgradeTitleFrom) {
            const saved = await persistWithRetry(() => {
              traceLiveSync(store, rows.length, Boolean(session));
              return appendChatEvents(id, rows, {
                session,
                expectedNextIndex: binding.confirmedNextIndex,
                expectedSessionId: binding.confirmedSession?.sessionId ?? null,
                ...(upgradeTitleFrom ? { upgradeTitleFrom } : {}),
              });
            });
            if (rows.length) {
              binding.confirmedNextIndex = rows[rows.length - 1]!.eventIndex + 1;
              if (generation === binding.transcript) binding.acknowledgedLiveCount += rows.length;
            }
            applyTitle(id, saved.title);
          }
          if (plan?.kind === "append") traceSend(binding, "append saved");
        }
        binding.batch.splice(0, batch.length);
        binding.eventIndex = Math.max(
          binding.eventIndex,
          binding.confirmedNextIndex,
        );
        if (session) binding.confirmedSession = session;
        if (batch.length || session || (plan && plan.kind !== "noop")) {
          clearSaveFailed();
        }
        if (turn && generation === binding.transcript) {
          if (turn.plan.kind !== "noop") {
            binding.archivedEvents = [...turn.merged];
            binding.savedEventCount = turn.plan.savedEventCount;
            void reloadChats({ silent: true });
          }
          evictRetainedOverflow();
        }
      } catch (cause) {
        markSaveFailed();
        throw cause;
      }
    });
  };
  const scheduleFlush = () => {
    if (binding.timer === null) binding.timer = setTimeout(flush, 250);
  };
  const retire = () => {
    const id = store.snapshot.session?.sessionId;
    if (!id || !deps.onInactive || hasUnusedPrewarm(store)) return;
    binding.inactiveSessionId = id;
    // onError also runs inside send(), before eve publishes the retraction.
    void Promise.resolve().then(() => afterSubmissions(store, () => {
      if (reconnect.current() && activeStoreRef.current === store &&
          store.snapshot.session?.sessionId === id) deps.onInactive?.(store);
    }));
  };
  binding.retrySync = () => {
    const snapshot = store.snapshot;
    // While live, retry only fully received lines. An idle failed finish also
    // needs the snapshot plan for history repair and title upgrades.
    const complete = snapshot.status === "idle" &&
      !binding.pendingMessage && binding.openLine.length === 0;
    flush(complete ? snapshot : undefined);
    return binding.queue;
  };

  const syncObs = () => {
    // Releasing eve's last observer also aborts pending submissions. In
    // particular a receipt can be live before its turn has been admitted.
    if (store.snapshot.status === "busy" && !activeTurn(store.snapshot.view)) return;
    syncObservationToView(binding, store.snapshot.view, () => store.observe());
  };
  const discardOpenLine = () => {
    discardLiveReplyLine(store);
    const prior = heldBeforeLine.get(binding);
    if (prior) {
      binding.catchUpHold = prior.hold;
      binding.catchUpHold.length = prior.length;
      heldBeforeLine.delete(binding);
    }
    binding.openLine.length = 0;
  };
  const releaseIdle = () => {
    if (store.snapshot.status === "busy") return;
    discardOpenLine();
    releaseObservation(binding);
  };
  const { revalidate } = deps;
  const reconnect = bindSessionReconnect(store, {
    eligible: () => !hasUnusedPrewarm(store) && (deps.canReconnect?.(store) ?? true),
    revalidate: revalidate && (async (current) => {
      if (!await revalidate(store, current)) return false;
      if (!current()) return false;
      if (store.snapshot.session && (binding.inactiveSessionId === store.snapshot.session.sessionId ||
          inactiveWriter(store.snapshot))) {
        retire();
        return false;
      }
      return true;
    }),
    observe: () => ensureObservation(binding, () => store.observe()),
    onSuccess: () => {
      if (inactiveWriter(store.snapshot)) {
        retire();
        return;
      }
      if (activeStoreRef.current === store) {
        applyCatchUpFlush(store, binding);
        deps.setConnectionError(null);
        if (binding.id && activeChatIdRef.current === binding.id) {
          markActiveChatRead(binding.id);
        }
      } else {
        binding.catchUpHold = [];
        if (store.snapshot.status === "busy") watchBackground();
      }
      syncObs();
    },
    onPause: releaseIdle,
    onTerminal: (error) => {
      if (isEveSessionInactive(error)) retire();
      else releaseIdle();
    },
  });
  store.setCallbacks({
    onEvent: (event) => {
      if (!reconnect.current()) return;
      trackLiveReplyLine(store, event.meta.endOfLine);
      if (event.meta.endOfLine !== false) {
        heldBeforeLine.delete(binding);
      } else if (!heldBeforeLine.has(binding)) {
        heldBeforeLine.set(binding, { hold: binding.catchUpHold, length: binding.catchUpHold.length });
      }
      if (__DEV__) {
        if (event.type === "model.requested") traceLiveStage(store, "model");
        if (event.type === "call.requested") traceLiveStage(store, "tool");
        if (event.type === "delivery.admitted" || event.type === "delivery.consumed") {
          traceLiveStage(store, "accepted");
        }
      }
      if (__DEV__ && event.meta.endOfLine !== false) traceLiveTick(store, "boundaries");
      if (event.type === "content.delta") {
        const data = event.data as {
          readonly delta?: unknown;
          readonly partId?: unknown;
          readonly kind?: unknown;
        };
        const delta = data.delta;
        if (typeof delta === "string") {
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
              turnRunning: activeTurn(store.snapshot.view) !== undefined,
            });
            const before = __DEV__ ? getLiveReplyVersion(store) : 0;
            const absorbed = absorbContentDelta(store, route.kind, {
              turnId,
              partId: data.partId,
              kind,
              delta,
            });
            if (__DEV__ && getLiveReplyVersion(store) !== before) {
              traceLiveDelta(store, data.partId, delta.length);
            }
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
        if (__DEV__) finishLiveTrace(store);
      } else if (event.type === "session.ended") {
        flushLiveReplyPublish(store);
        cancelConnectingLateWatch(store);
        resetWaitingLabel(store);
        binding.catchUpHold = [];
        clearLiveReplyText(store);
        if (event.meta.endOfLine !== false) retire();
      }
      if (!binding.id) return;
      binding.openLine.push(event);
      if (event.meta.endOfLine === false) return;
      // Catch-up may replay a damaged prefix. It belongs to the live view only.
      if (event.meta.position.line < binding.replayThrough) {
        binding.acknowledgedLiveCount += binding.openLine.length;
        binding.openLine.length = 0;
        return;
      }
      if (binding.openLine.some(part => part.type === "delivery.consumed")) {
        traceSend(binding, "eve accepted");
        binding.pendingMessage = null;
        if (activeStoreRef.current === store) setPendingMessage(null);
      }
      for (const part of binding.openLine) {
        binding.transcript.push(...historyEventTurns(part, binding.eventIndex));
        binding.batch.push({ event: part, eventIndex: binding.eventIndex++ });
      }
      binding.openLine.length = 0;
      scheduleFlush();
    },
    onSessionChange: (session) => {
      if (!reconnect.current()) return;
      if (!session) {
        reconnect.pause();
        discardOpenLine();
        clearLiveReplyText(store);
        cancelConnectingLateWatch(store);
        resetWaitingLabel(store);
        binding.catchUpHold = [];
      }
      if (!binding.id || hasUnusedPrewarm(store)) return;
      if (!session) {
        flush();
        binding.latestSession = undefined;
        return;
      }
      if (sessionChanged(binding.latestSession, session)) {
        binding.latestSession = session;
      }
      // eve calls this after onEvent for each completed line. Wait until
      // here for the size trigger so the last row and cursor travel together.
      const last = binding.batch.at(-1)?.event.type;
      const full = binding.eventIndex - binding.queuedNextIndex >= 20;
      if (last === "session.ended" || (full && last !== "turn.settled")) {
        flush();
      } else {
        scheduleFlush();
      }
    },
    onFinish: (snapshot) => {
      if (!reconnect.current()) return;
      syncObs();
      // The final snapshot is now published. Do not discard the prefix in
      // onEvent before the last line commits, or during a subsequent turn.
      if (snapshot.status === "idle") clearLiveReplyText(store);
      if (!binding.id) return;
      if (binding.pendingMessage && activeStoreRef.current === store) {
        setPendingMessage(binding.pendingMessage);
      }
      if (
        snapshot.session &&
        sessionChanged(binding.latestSession, snapshot.session)
      ) {
        binding.latestSession = snapshot.session;
      }
      flush(binding.pendingMessage ? undefined : snapshot);
    },
    onError: (error) => {
      if (!reconnect.current() || hasUnusedPrewarm(store) || error instanceof SendDenied) return;
      // eve abandons the incomplete line and replays it from the last cursor.
      discardOpenLine();
      flush();
      if (activeStoreRef.current === store && binding.pendingMessage) {
        setPendingMessage(binding.pendingMessage);
      }
      if (isEveSessionInactive(error)) {
        retire();
        return;
      }
      // Explicit POST rejection belongs to send-retry. Racing it with a
      // resume would cause eve to reject the next attempt as "resuming".
      if ((error as { code?: string }).code === "session_not_ready" &&
          store.snapshot.status === "busy" && binding.sendPrepared) return;
      // A settled model failure also calls onError. Resuming would erase it.
      if (store.snapshot.session && isTransportError(error) &&
          (activeStoreRef.current === store || binding.stopObserving)) {
        void reconnect.request();
      }
    },
    prepareSend: async (input) => {
      const warming = pendingPrewarm(store);
      binding.sendPrepared = false;
      binding.sendStartedAt = performance.now();
      if (__DEV__) beginLiveTrace(store);
      ensureObservation(binding, () => store.observe());
      const message = preparationMessage(input);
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

      const remoteAgentId = activeStoreRef.current === store
        ? getRemoteAgentSelection()
        : binding.remoteAgentId;
      const customAgentId = binding.customAgent?.id ??
        (activeStoreRef.current === store ? activeCustomAgentRef.current?.id : null);
      const supportsWorkMode = !remoteAgentId && !customAgentId;
      let workMode = binding.workMode.getSnapshot().mode;
      const context = buildTurnClientContext(
        projectId,
        binding.id,
        customAgentId,
        binding.builtinSpecialistKey,
        remoteAgentId,
      );
      if (!binding.id && getEphemeralMode()) {
        const limit = await checkSendLimit(message ? { message } : undefined);
        if (!limit.allowed) {
          throw new SendDenied(`${limit.message} Retry in ${limit.retryAfter}s.`, 429);
        }
        if (activeStoreRef.current === store) {
          setActiveTitle("Temporary chat");
        }
      } else {
        const isNew = !binding.id;
        if (warming) await warming;
        const target = preparationTarget(input, {
          chatId: binding.id,
          projectId,
          session: store.snapshot.session,
          expectedSessionId: isNew || hasUnusedPrewarm(store) ? null :
            store.snapshot.session?.sessionId ?? binding.confirmedSession?.sessionId ?? null,
          builtinSpecialistKey: binding.builtinSpecialistKey,
          ...(isNew && supportsWorkMode ? { workMode } : {}),
        });
        const { result, mode } = await binding.workMode.prepare(async () => {
          return prepareChatSend({
            ...target,
            message: message || undefined,
          });
        });
        if (!result.allowed) {
          throw new SendDenied(`${result.message} Retry in ${result.retryAfter}s.`, 429);
        }
        const created = result.chat;
        if (target.session && (isNew || hasUnusedPrewarm(store))) binding.confirmedSession = target.session;
        workMode = mode;
        binding.id = created.id;
        binding.projectId = created.projectId;
        if (isNew) binding.remoteAgentId = remoteAgentId;
        if (isNew && remoteAgentId) {
          const bindRemote = () =>
            setChatRemoteAgent(created.id, remoteAgentId);
          void bindRemote().catch(() => {
            void bindRemote().catch(() => {});
          });
        }
        if (isNew) binding.title = created.title;
        if (activeStoreRef.current === store) {
          activeChatIdRef.current = created.id;
          setActiveChatId(created.id);
          if (isNew) setActiveTitle(created.title);
          activeProjectIdRef.current = binding.projectId;
          setActiveProjectIdState(binding.projectId);
        }
        if (isNew && !binding.builtinSpecialistKey) {
          setChats((current) => [
            {
              ...created,
              workMode,
              updatedAt: new Date().toISOString(),
              remoteAgentId,
              waitingForInput: false,
              presence: "working" as const,
              mode: target.kind === "job" ? "durable" : "quick",
            },
            ...current.filter((chat) => chat.id !== created.id),
          ]);
        }
      }
      claimPrewarm(store);
      binding.pendingMessage = message || null;
      traceSend(binding, "pending marker saved");
      if (binding.id) touchRetained(binding.id, store);
      try {
        const payload = enrichPrepareSendPayload(input, {
          context,
          workMode: supportsWorkMode ? workMode : undefined,
          projectId: binding.projectId ?? projectId,
          chatId: binding.id,
        });
        binding.sendPrepared = true;
        if (__DEV__) traceLiveStage(store, "prepared");
        // Start the stalled-connection watch right as we hand off to eve's
        // network transport (not before preparation/enrichment).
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

  function watchBackground() {
    if (!backgroundPresenceUnsubs.current.has(store)) {
      let lastWaiting = hasPendingAction(store.snapshot);
      let lastStatus = store.snapshot.status;
      let lastEvents = store.snapshot.events;
      const stopBackground = store.subscribe(() => {
        if (!reconnect.current() || activeStoreRef.current === store) return;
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
        if (busy) return;
        flush();
        discardOpenLine();
        releaseObservation(binding);
        backgroundPresenceUnsubs.current.delete(store);
        stopBackground();
      });
      backgroundPresenceUnsubs.current.set(store, stopBackground);
    }
  }

  if (store.snapshot.session || (binding.id && deps.revalidate)) {
    void reconnect.request();
  } else if (binding.id && activeChatIdRef.current === binding.id) {
    markActiveChatRead(binding.id);
  }

  return () => {
    if (!reconnect.current()) return;
    abandonPrewarm(store);
    flush();
    if (shouldKeepBackgroundSubscription({
      status: store.snapshot.status,
      pendingMessage: Boolean(binding.pendingMessage) && store.snapshot.status !== "idle",
    }) || activeTurn(store.snapshot.view)) {
      watchBackground();
      return;
    }
    reconnect.pause();
    discardOpenLine();
    releaseObservation(binding);
  };
}