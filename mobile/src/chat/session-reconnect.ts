import type { SessionStore } from "eve/client";
import {
  createReconnectController,
  isPendingSubmission,
  isTransportError,
} from "../../../lib/chat/session-reconnect";
import { errorSummary } from "../agent-debug-log";

const DEFAULT_BACKOFF_MS = [250, 750, 1_500] as const;

export type ReconnectResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

type ReconnectOwner = {
  request: () => Promise<boolean>;
  pause: () => void;
};

// A retired writer must not fall back to the standalone send-retry path.
const owners = new WeakMap<SessionStore, ReconnectOwner | null>();

export function bindSessionReconnect(store: SessionStore, options: {
  eligible: () => boolean;
  revalidate?: (current: () => boolean) => Promise<boolean>;
  observe: () => void;
  onSuccess: () => void;
  onPause?: () => void;
  onTerminal: (error: unknown) => void;
}) {
  owners.get(store)?.pause();
  let controller: ReturnType<typeof createReconnectController> | undefined;
  let handle: string | undefined;
  const current = () => owners.get(store) === owner;
  function pause() {
    controller?.dispose();
    controller = undefined;
  }
  function request(): Promise<boolean> {
    if (!current() || !options.eligible()) return Promise.resolve(false);
    const id = store.snapshot.session?.sessionId;
    if (controller && handle === id) return controller.request();
    pause();
    handle = id;
    const eligible = (): boolean => current() && controller === next &&
      store.snapshot.session?.sessionId === id && options.eligible();
    const next = createReconnectController({
      eligible,
      async resume() {
        if (options.revalidate && !(await options.revalidate(eligible))) {
          throw new Error("Conversation changed.");
        }
        if (!eligible() || !id) return;
        options.observe();
        try {
          await store.resume();
          // The socket can fail just after reaching the tail. The nested
          // onError joined this flight, so recheck before reporting success.
          if (isTransportError(store.snapshot.error)) throw store.snapshot.error;
        } catch (error) {
          if (eligible() && !isPendingSubmission(error)) options.onPause?.();
          throw error;
        }
      },
      onSuccess: options.onSuccess,
      onTerminal: options.onTerminal,
    });
    controller = next;
    return next.request();
  }
  const owner: ReconnectOwner = {
    request,
    pause() {
      pause();
      options.onPause?.();
    },
  };
  owners.set(store, owner);
  return { current, request, pause };
}

export function pauseSessionReconnect(store: SessionStore) {
  owners.get(store)?.pause();
}

export function disposeSessionReconnect(store: SessionStore) {
  pauseSessionReconnect(store);
  owners.set(store, null);
}

export function requestSessionReconnect(store: SessionStore): Promise<boolean> {
  return owners.get(store)?.request() ?? Promise.resolve(false);
}

/** Delivery catch-up shares the mounted writer's flight, but a send must
 * return to its receipt/draft checks even if the socket stays down. */
export async function reconnectSession(
  store: SessionStore,
  options: {
    readonly offline?: boolean;
    readonly backoffMs?: readonly number[];
  } = {},
): Promise<ReconnectResult> {
  if (options.offline) {
    return { ok: false, error: "You're offline." };
  }
  if (!store.snapshot.session) {
    return { ok: true };
  }

  if (owners.has(store)) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const ok = await Promise.race([
        requestSessionReconnect(store),
        new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), 2_500); }),
      ]);
      return ok ? { ok } : { ok, error: "Could not reconnect." };
    } finally {
      clearTimeout(timer);
    }
  }

  // Standalone callers have no provider to dispose a long-lived controller.
  const sessionId = store.snapshot.session.sessionId;
  const delays = options.backoffMs ?? DEFAULT_BACKOFF_MS;
  let lastError: string | null = null;

  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (attempt > 0) {
      const wait = delays[attempt - 1] ?? delays[delays.length - 1]!;
      await sleep(wait);
    }

    if (store.snapshot.session?.sessionId !== sessionId) break;
    try {
      await store.resume();
      return { ok: true };
    } catch (cause) {
      const message = errorSummary(cause) ?? "Could not reconnect.";
      if (isPendingSubmission(cause) && attempt === delays.length) {
        return { ok: true };
      }
      lastError = message;
      if (!isPendingSubmission(cause) && !isTransportError(cause)) break;
    }
  }

  return {
    ok: false,
    error: lastError ?? "Could not reconnect to Pearl.",
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
