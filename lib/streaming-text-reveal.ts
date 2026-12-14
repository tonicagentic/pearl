import { useEffect, useLayoutEffect, useMemo } from "react";

/**
 * Tokenizer + tip-fade helper for streaming assistant text.
 * Shows the full received buffer immediately (no typewriter rate cap).
 * Keyed module progress survives React remounts during high-frequency deltas.
 *
 * Legacy `wordsPerSecond` args are kept for call-site compatibility and ignored.
 */

export type Token = { text: string; start: number; end: number };

/** Whole words with their trailing whitespace, each with its source range. */
export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  const re = /\S+\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    tokens.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return tokens;
}

/** Legacy API default — ignored by advance (kept for call-site compatibility). */
export const DEFAULT_WORDS_PER_SECOND = 20;

/** Fallback key when callers omit a per-part id (legacy single-slot behavior). */
const DEFAULT_REVEAL_KEY = "__default__";

export type StreamingReveal = {
  /** Prefix of `text` ending on a word boundary. */
  readonly visibleText: string;
  /** Characters shown (end of last visible token). */
  readonly revealed: number;
  /** Last shown word end without trailing space (cursor sits against it). */
  readonly clip: number;
  /** Words still buffered or stream still open. */
  readonly writing: boolean;
  /** Character offset — words starting before this were present at mount. */
  readonly fadeFrom: number;
  /** Word index — only tokens at/after this get st-fade (tip fade). */
  readonly fadeFromWord: number;
  readonly tokens: readonly Token[];
  readonly visibleCount: number;
};

type RevealProgress = {
  shown: number;
  /** 0 means "treat next paint as a fresh frontier" for tip fade only. */
  tickAt: number;
  fadeFromWord: number;
  fadeFromChar: number;
};

/**
 * Survive React remounts during high-frequency delta re-renders.
 * Progress is keyed by message/part so concurrent streaming trees do not share
 * or reset each other's cursor. Settled markdown must not reset during render.
 */
const progressByKey = new Map<string, RevealProgress>();

type NativeTip = { text: string; start: number | null };
const nativeTips = new Map<string, NativeTip>();

/** Only inspect the append and its left boundary. An extension of a partial
 * word keeps its key; a burst, replacement or already-buffered reply snaps. */
export function nextStreamingTip(previous: NativeTip | undefined, text: string): number | null {
  if (!previous?.text || !text.startsWith(previous.text)) return null;
  const offset = previous.text.length - 1;
  let start = previous.start;
  let added = false;
  for (let i = offset + 1; i < text.length; i++) {
    if (/\s/.test(text[i - 1]!) && !/\s/.test(text[i]!)) {
      if (added) return null;
      start = i;
      added = true;
    }
  }
  return start;
}

/** The native renderer always paints the full string. Unlike the desktop
 * reveal API it needs only a single character offset, not a token array.
 * Commit progress after React accepts a render; abandoned renders don't count. */
export function useStreamingTip(text: string, key: string | undefined, motion: boolean) {
  const start = motion && key ? nextStreamingTip(nativeTips.get(key), text) : null;
  useLayoutEffect(() => {
    if (!key) return;
    const current = { text, start };
    nativeTips.set(key, current);
    return () => {
      if (nativeTips.get(key) === current) nativeTips.delete(key);
    };
  }, [key, text, start]);
  return start;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function resolveKey(key?: string | null): string {
  return key && key.length > 0 ? key : DEFAULT_REVEAL_KEY;
}

function getProgress(key: string): RevealProgress {
  let progress = progressByKey.get(key);
  if (!progress) {
    progress = {
      shown: 0,
      tickAt: nowMs(),
      fadeFromWord: 0,
      fadeFromChar: 0,
    };
    progressByKey.set(key, progress);
  }
  return progress;
}

function resetTurn(key: string): void {
  const progress = getProgress(key);
  progress.shown = 0;
  progress.tickAt = nowMs();
  progress.fadeFromWord = 0;
  progress.fadeFromChar = 0;
}

function snapProgress(progress: RevealProgress): void {
  // tickAt == 0 is the "jump to ready" signal; shown stays put so we never
  // re-pace text the user already saw.
  progress.tickAt = 0;
}

/**
 * Force the next streaming paint to show whatever is already buffered with
 * no fade. Used after catch-up seeds the live overlay so held text snaps in
 * and only tokens that arrive afterward tip-fade.
 *
 * Omit `key` (catch-up / legacy) to snap every slot — the message/part id is
 * not known yet, and only the active chat paints. Pass a key to snap one part.
 */
export function snapStreamingReveal(key?: string | null): void {
  if (key) nativeTips.delete(key);
  else nativeTips.clear();
  if (key == null || key.length === 0) {
    if (progressByKey.size === 0) {
      snapProgress(getProgress(DEFAULT_REVEAL_KEY));
      return;
    }
    for (const progress of progressByKey.values()) {
      snapProgress(progress);
    }
    return;
  }
  snapProgress(getProgress(resolveKey(key)));
}

/** Max words in one coalesced live frame that still get the rolling word fade. */
const LIVE_FADE_BURST_MAX = 12;

/**
 * Reveal everything the model has already produced.
 * Word-rate typewriter caps were removed so fast models don't re-pace
 * buffered text. Live coalesced arrivals (1..12 words per frame) fade in as a
 * smooth rolling wave; catch-up snaps and large dumps append in place with no
 * fade so reopened threads never replay animation.
 */
export function advanceStreamingReveal(
  tokens: readonly Token[],
  wordsPerSecond: number = DEFAULT_WORDS_PER_SECOND,
  now: number = nowMs(),
  key?: string | null,
): {
  readonly shown: number;
  readonly fadeFromWord: number;
  readonly fadeFromChar: number;
} {
  void wordsPerSecond;
  const progress = getProgress(resolveKey(key));
  const ready = tokens.length;
  const previousShown = Math.floor(progress.shown);

  // Idempotent when called repeatedly with the same token count (e.g. React 19
  // StrictMode double-render or unrelated parent re-render) unless snapped.
  if (ready === previousShown && progress.tickAt !== 0) {
    return {
      shown: ready,
      fadeFromWord: progress.fadeFromWord,
      fadeFromChar: progress.fadeFromChar,
    };
  }

  // Always show the full received buffer — never lag behind the wire.
  progress.shown = ready;

  if (progress.tickAt === 0) {
    // Snap: show everything with no fade.
    progress.fadeFromWord = ready;
    progress.fadeFromChar = ready > 0 ? (tokens[ready - 1]?.end ?? 0) : 0;
  } else if (ready > previousShown) {
    const gained = ready - previousShown;
    if (gained <= LIVE_FADE_BURST_MAX) {
      // Live delta (single word or fast-model coalesced chunk): fade from the
      // previous frontier so words roll in continuously like ChatGPT.
      progress.fadeFromWord = previousShown;
      progress.fadeFromChar =
        previousShown > 0 ? (tokens[previousShown - 1]?.end ?? 0) : 0;
    } else {
      // Large catch-up / hydrate dump: append in place with no fade.
      progress.fadeFromWord = ready;
      progress.fadeFromChar = ready > 0 ? (tokens[ready - 1]?.end ?? 0) : 0;
    }
  } else if (ready < previousShown) {
    progress.fadeFromWord = ready;
    progress.fadeFromChar = ready > 0 ? (tokens[ready - 1]?.end ?? 0) : 0;
  }

  progress.tickAt = now;

  return {
    shown: ready,
    fadeFromWord: progress.fadeFromWord,
    fadeFromChar: progress.fadeFromChar,
  };
}

/**
 * Show the full received buffer immediately while the stream is live.
 * Optional tip fade marks the newest word when arrival is slow.
 * When the turn ends, the remainder is already shown — no post-complete catch-up.
 *
 * Progress is keyed module state so remounts cannot pin the UI on a lone
 * cursor while hundreds of words sit buffered, and concurrent parts do not
 * share one cursor. Caret blink must not drive reveal.
 */
export function useStreamingReveal(
  text: string,
  streaming: boolean,
  wordsPerSecond: number = DEFAULT_WORDS_PER_SECOND,
  key?: string | null,
): StreamingReveal {
  void wordsPerSecond;
  const revealKey = resolveKey(key);
  const tokens = useMemo(() => tokenize(text), [text]);
  const ready = tokens.length;
  const progress = getProgress(revealKey);

  // Parent already re-renders when `text` grows — derive from module progress
  // only. Mid-render setState used to discard that pass and tokenize twice.
  if (streaming) {
    advanceStreamingReveal(tokens, DEFAULT_WORDS_PER_SECOND, nowMs(), revealKey);
  }

  // Leaving streaming entirely — or unmounting the live turn — resets so the
  // next thread open first-paints with a snap instead of continuing old fade.
  useEffect(() => {
    if (!streaming) {
      resetTurn(revealKey);
    }
  }, [streaming, revealKey]);

  const visibleCount = ready;
  const lastToken = visibleCount > 0 ? tokens[visibleCount - 1]! : null;
  const revealed = lastToken ? lastToken.end : 0;
  const clip = lastToken
    ? lastToken.start + lastToken.text.trimEnd().length
    : 0;
  const writing = streaming;
  const fadeFrom = streaming ? progress.fadeFromChar : text.length;
  const fadeFromWord = streaming ? progress.fadeFromWord : ready;

  return {
    visibleText: text.slice(0, revealed),
    revealed,
    clip,
    writing,
    fadeFrom,
    fadeFromWord,
    tokens,
    visibleCount,
  };
}

/** Test helper — clear cross-turn module progress. */
export function __resetStreamingRevealForTests(): void {
  progressByKey.clear();
  nativeTips.clear();
}
