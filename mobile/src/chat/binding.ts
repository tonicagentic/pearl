import type { SessionStreamEvent } from "eve/client";
import type { CustomAgentRef } from "../chats-client";
import type { HeldDelta } from "./catch-up";

export type ChatBinding = {
  id: string | null;
  title: string;
  projectId: string | null;
  remoteAgentId: string | null;
  customAgent: CustomAgentRef | null;
  builtinSpecialistKey: string | null;
  pendingMessage: string | null;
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
  /** Local merged event count after the last confirmed persist; skips idle saves. */
  savedEventCount: number;
  /**
   * Pearl UI events retained across `newSession()` so snapshots cannot wipe
   * history when the live store only holds the new session's stream.
   */
  archivedEvents: SessionStreamEvent[];
  /** Guards a single seamless dead-session recovery per send attempt. */
  sessionRecoveryAttempted: boolean;
  /** Last time a stream error tried to reattach, so a dead socket cannot loop. */
  streamResumeAt: number;
  /**
   * Text content.deltas held while status is `resuming`. Flushed when resume
   * settles — seeded into the live overlay if the turn is still busy, else dropped.
   */
  catchUpHold: HeldDelta[];
  queue: Promise<void>;
  batch: { event: SessionStreamEvent; eventIndex: number }[];
  timer: ReturnType<typeof setTimeout> | null;
  syncFailed: boolean;
  /** Release SessionStore observation when the store is no longer mounted. */
  stopObserving: (() => void) | null;
};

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
  readonly pendingMessage: string | null;
  readonly nextEventIndex: number;
  readonly hydratedFromIndex: number;
  readonly savedEventCount: number;
  readonly archivedEvents: SessionStreamEvent[];
}): ChatBinding {
  return {
    id: input.id,
    title: input.title,
    projectId: input.projectId,
    remoteAgentId: input.remoteAgentId,
    customAgent: input.customAgent,
    builtinSpecialistKey: input.builtinSpecialistKey,
    pendingMessage: input.pendingMessage,
    sendPrepared: false,
    sendStartedAt: null,
    eventIndex: input.nextEventIndex,
    confirmedNextIndex: input.nextEventIndex,
    hydratedFromIndex: input.hydratedFromIndex,
    savedEventCount: input.savedEventCount,
    archivedEvents: input.archivedEvents,
    sessionRecoveryAttempted: false,
    streamResumeAt: 0,
    catchUpHold: [],
    queue: Promise.resolve(),
    batch: [],
    timer: null,
    syncFailed: false,
    stopObserving: null,
  };
}