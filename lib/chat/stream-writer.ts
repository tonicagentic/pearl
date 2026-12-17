import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import { historyEventTurns } from "./offline-history.ts";
import type { SpokenTurn } from "./spoken-turns.ts";
import type { IndexedEvent } from "./transcript.ts";

type Write = {
  chatId: string;
  events: readonly IndexedEvent[];
  session?: ClientSessionState;
  expectedNextIndex: number;
  expectedSessionId: string | null;
};

/** One mounted writer. A queued finish captures a line boundary, not a mutable batch. */
export function createStreamWriter(input: {
  nextIndex: number;
  sessionId: string | null;
  inbox?: string;
  seedLength: number;
  replayThrough: number;
  save: (write: Write) => Promise<void>;
}) {
  let expectedSessionId = input.sessionId;
  let confirmedInbox = input.inbox;
  let confirmed = input.nextIndex;
  let acknowledged = input.seedLength;
  let queue = Promise.resolve();
  const pending: IndexedEvent[] = [];
  const line: SessionStreamEvent[] = [];
  const transcript: SpokenTurn[] = [];
  return {
    get nextIndex() { return confirmed + pending.length; },
    get confirmed() { return confirmed; },
    get acknowledged() { return acknowledged; },
    get transcript() { return transcript; },
    discardLine() { line.length = 0; },
    bind(id: string) { expectedSessionId ??= id; },
    receive(event: SessionStreamEvent) {
      line.push(event);
      if (event.meta.endOfLine === false) return false;
      if (event.meta.position.line < input.replayThrough) {
        acknowledged += line.length;
      } else {
        for (const part of line) {
          const eventIndex = confirmed + pending.length;
          pending.push({ eventIndex, event: part });
          transcript.push(...historyEventTurns(part, eventIndex));
        }
      }
      line.length = 0;
      return true;
    },
    flush(chatId: string, session?: ClientSessionState) {
      const through = confirmed + pending.length;
      const operation = queue.then(async () => {
        const events = pending.slice(0, through - confirmed);
        if (events.length || (session && (session.sessionId !== expectedSessionId ||
            session.inbox !== confirmedInbox))) {
          await input.save({
            chatId, events, session, expectedNextIndex: confirmed, expectedSessionId,
          });
          pending.splice(0, events.length);
          confirmed = through;
          acknowledged += events.length;
          if (session) {
            expectedSessionId = session.sessionId;
            confirmedInbox = session.inbox;
          }
        }
        return { confirmed, acknowledged };
      });
      // Keep a rejected prefix in pending for the next flush, including cleanup.
      queue = operation.then(() => {}, () => {});
      return operation;
    },
  };
}
