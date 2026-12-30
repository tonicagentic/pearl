import {
  characterSeed,
  defaultCharacter,
  parseCharacter,
  type Character,
} from "./config.ts";

export type PearlCharacterState = {
  readonly character: Character;
  readonly seed: number;
  readonly loading: boolean;
  readonly error: string | null;
  readonly refresh: () => void;
  readonly save: (character: Character) => Promise<boolean>;
};

export type CharacterFetch = (path: string, options: RequestInit) => Promise<Response>;

// One instance per account and provider, never a process-wide user cache.
export function createCharacterSync(accountId: string | null, request: CharacterFetch) {
  const listeners = new Set<() => void>();
  let active: AbortController | null = null;
  let writes: Promise<boolean> | null = null;
  let state: PearlCharacterState = {
    character: defaultCharacter,
    seed: characterSeed(accountId ?? ""),
    loading: Boolean(accountId),
    error: null,
    refresh,
    save,
  };

  async function run(next?: Character): Promise<boolean> {
    if (!accountId || !listeners.size) return false;
    active?.abort();
    const controller = new AbortController();
    active = controller;
    try {
      const response = await request("/api/pearl-character", {
        method: next ? "POST" : "GET",
        headers: {
          "X-Pearl-Account-Id": accountId,
          ...(next && { "Content-Type": "application/json" }),
        },
        body: next ? JSON.stringify(next) : undefined,
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      const parsed = parseCharacter((await response.json()).character);
      if (!parsed.success) throw new Error();
      const character = parsed.data;
      if (controller.signal.aborted) return false;
      state = { ...state, character, loading: false, error: null };
      return true;
    } catch {
      if (controller.signal.aborted) return false;
      const error = `Could not ${next ? "save" : "load"} your Pearl character.`;
      state = { ...state, loading: false, error };
      return false;
    } finally {
      if (!controller.signal.aborted) {
        active = null;
        listeners.forEach((notify) => notify());
      }
    }
  }

  function refresh() {
    // Foreground reads must never overtake a save or erase a save error.
    if (!writes) void run();
  }

  function save(character: Character) {
    // Queue overlapping writes so the database also sees them in order.
    const pending = writes ? writes.then(() => run(character)) : run(character);
    writes = pending;
    void pending.then(() => {
      if (writes === pending) writes = null;
    });
    return pending;
  }

  return {
    getSnapshot: () => state,
    subscribe(notify: () => void) {
      listeners.add(notify);
      if (listeners.size === 1) refresh();
      return () => {
        listeners.delete(notify);
        if (!listeners.size) active?.abort();
      };
    },
  };
}
