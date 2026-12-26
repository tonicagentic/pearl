import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import type { ScrollbackTurn } from "../../../lib/chat/archive-scrollback";
import type { TranscriptSeed } from "../../../lib/chat/transcript";
import { mergeEventsForSnapshot } from "../../../lib/chat/eve-session-recovery";
import { planTurnPersist } from "../../../lib/chat/persist-turn";
import type { CustomAgentRef } from "../chats-client";
import type { SpokenTurn } from "../../../lib/chat/spoken-turns";
import type { HeldDelta } from "./catch-up";
import type { InterruptedRequest } from "./session-recovery";
import { ChatWorkMode, chatWorkMode } from "./work-mode";
import type { WorkMode } from "../../../lib/work-mode";

export type ChatBinding = {
  id: string | null;
  title: string;
  projectId: string | null;
  remoteAgentId: string | null;
  customAgent: CustomAgentRef | null;
  builtinSpecialistKey: string | null;
  readonly workMode: ChatWorkMode;
  pendingMessage: string | null;
  /** Read-only overlays survive LRU re-selection, including a failed refresh. */
  spokenTurns: readonly SpokenTurn[];
  quickTurns: readonly SpokenTurn[];
  sendPrepared: boolean;
  sendStartedAt: number | null;
  /** Absolute durable index for the next append. */
  eventIndex: number;
  /** Absolute index after the last confirmed durable write. */
  confirmedNextIndex: number;
  /**
   * Absolute index of the first event this device loaded. Non-zero means a
   * full snapshot would delete unseen prefix rows.
   */
  hydratedFromIndex: number;
  /** Older turns exist above this tail. */
  hasOlder: boolean;
  /** Next `beforeIndex` for a history page. Moves backward as pages load. */
  historyBeforeIndex: number;
  /** Separate cursor for the server-owned archive. */
  archiveBefore?: number | null;
  /** Read-only pages above the live tail. Never written into SessionStore. */
  olderMessages: readonly ScrollbackTurn[];
  olderLoading: boolean;
  transcript: SpokenTurn[];
  replayIds: TranscriptSeed["replayIds"];
  replayThrough: number;
  acknowledgedLiveCount: number;
  /** Local merged event count after the last confirmed persist; skips idle saves. */
  savedEventCount: number;
  /** Only the current session's hydrated and settled events. */
  archivedEvents: SessionStreamEvent[];
  /** Guards a single seamless dead-session recovery per send attempt. */
  sessionRecoveryAttempted: boolean;
  /** A successful read cannot revive a writer that already rejected a POST. */
  inactiveSessionId?: string;
  interrupted?: InterruptedRequest;
  /**
   * Text content.deltas held while status is `resuming`. Flushed when resume
   * settles — seeded into the live overlay if the turn is still busy, else dropped.
   */
  catchUpHold: HeldDelta[];
  queue: Promise<void>;
  /** eve can discard and replay an interrupted line before issuing its cursor. */
  openLine: SessionStreamEvent[];
  /** Complete rows stay here until acknowledged, including queued writes. */
  batch: { event: SessionStreamEvent; eventIndex: number }[];
  queuedNextIndex: number;
  latestSession: ClientSessionState | undefined;
  confirmedSession: ClientSessionState | undefined;
  /** Foreground and manual retries must use the same ordered writer. */
  retrySync?: () => Promise<void>;
  timer: ReturnType<typeof setTimeout> | null;
  syncFailed: boolean;
  /** Release SessionStore observation when the store is no longer mounted. */
  stopObserving: (() => void) | null;
};

/** Plan after earlier queued writes settle, using the same local window as hydration. */
export function planBindingFinish(
  binding: ChatBinding,
  events: readonly SessionStreamEvent[],
  session: ClientSessionState | undefined,
) {
  const archived = binding.archivedEvents;
  // After newSession(), the store only contains the replacement session.
  // Subsequent finishes retain that session's immutable first event by reference.
  const start = events.length ? archived.indexOf(events[0]!) : -1;
  const live = start > 0 ? [...archived.slice(0, start), ...events] : events;
  const merged = mergeEventsForSnapshot(archived, live);
  const plan = planTurnPersist({
    archived,
    // A truncated window is append-only. Include its retained prefix when
    // computing how many rows of a replacement session already landed.
    live: binding.hydratedFromIndex > 0 && live.length ? merged : live,
    hydratedFromIndex: binding.hydratedFromIndex,
    confirmedNextIndex: binding.confirmedNextIndex,
    acknowledgedLiveCount: binding.acknowledgedLiveCount,
    savedEventCount: binding.savedEventCount,
    session,
  });
  return { plan, merged };
}

export const traceSend = (binding: ChatBinding, stage: string) => {
  if (__DEV__ && binding.sendStartedAt !== null) {
    console.info(
      `[mobile send] ${stage} +${Math.round(performance.now() - binding.sendStartedAt)}ms`,
    );
  }
};

export function createChatBinding(input: {
  readonly id: string | null;
  readonly title: string;
  readonly projectId: string | null;
  readonly remoteAgentId: string | null;
  readonly customAgent: CustomAgentRef | null;
  readonly builtinSpecialistKey: string | null;
  readonly workMode?: WorkMode | null;
  readonly pendingMessage: string | null;
  readonly spokenTurns?: readonly SpokenTurn[];
  readonly quickTurns?: readonly SpokenTurn[];
  readonly nextEventIndex: number;
  readonly hydratedFromIndex: number;
  readonly hasOlder?: boolean;
  readonly archiveBefore?: number | null;
  readonly initialSession?: ClientSessionState;
  readonly seed?: TranscriptSeed;
  readonly savedEventCount: number;
  readonly archivedEvents: SessionStreamEvent[];
}): ChatBinding {
  // Older servers can return a negative cursor for a scheduled chat with
  // only presence mirrors. Keep valid absolute offsets on truncated loads.
  const hydratedFromIndex = Math.max(0, input.hydratedFromIndex);
  const nextEventIndex = Math.max(hydratedFromIndex, input.nextEventIndex);
  return {
    id: input.id,
    title: input.title,
    projectId: input.projectId,
    remoteAgentId: input.remoteAgentId,
    customAgent: input.customAgent,
    builtinSpecialistKey: input.builtinSpecialistKey,
    workMode: new ChatWorkMode(chatWorkMode(input)),
    pendingMessage: input.pendingMessage,
    spokenTurns: input.spokenTurns ?? [],
    quickTurns: input.quickTurns ?? [],
    sendPrepared: false,
    sendStartedAt: null,
    eventIndex: nextEventIndex,
    confirmedNextIndex: nextEventIndex,
    hydratedFromIndex,
    hasOlder: input.hasOlder ?? false,
    archiveBefore: input.archiveBefore,
    historyBeforeIndex: hydratedFromIndex,
    olderMessages: input.seed?.archive ?? [],
    olderLoading: false,
    transcript: [...(input.seed?.transcript ?? [])],
    replayIds: input.seed?.replayIds,
    replayThrough: input.seed?.replayThrough ?? 0,
    acknowledgedLiveCount: input.savedEventCount,
    savedEventCount: input.savedEventCount,
    archivedEvents: input.archivedEvents,
    sessionRecoveryAttempted: false,
    catchUpHold: [],
    queue: Promise.resolve(),
    openLine: [],
    batch: [],
    queuedNextIndex: nextEventIndex,
    latestSession: input.initialSession,
    confirmedSession: input.initialSession,
    timer: null,
    syncFailed: false,
    stopObserving: null,
  };
}