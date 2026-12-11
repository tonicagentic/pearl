"use client";

import { useEffect, useRef } from "react";

import { useSecondTick } from "@/src/use-second-tick";

export type ElapsedOptions = {
  /** Freeze the displayed seconds without clearing (HITL / requires-action). */
  readonly paused?: boolean;
  /**
   * Absolute epoch ms for the turn start (first turn-scoped event). When set,
   * elapsed tracks wall time from that anchor so live matches settled duration.
   */
  readonly sinceMs?: number | null;
};

function formatSeconds(ms: number): string {
  return `${Math.max(0, Math.round(ms / 1000))}s`;
}

/**
 * Live elapsed badge for a streaming view. Starts when `active` flips true,
 * clears when it flips false. With `paused`, keeps the last label. With
 * `sinceMs`, measures from that event timestamp instead of mount time.
 */
export function useElapsedLabel(
  active: boolean,
  options: ElapsedOptions = {},
): string | undefined {
  const { paused = false, sinceMs = null } = options;
  const fallbackStartRef = useRef<number | null>(null);
  const frozenMsRef = useRef<number | null>(null);

  const ticking = active && !paused;
  const tickNow = useSecondTick(ticking);

  useEffect(() => {
    if (!active) {
      fallbackStartRef.current = null;
      frozenMsRef.current = null;
      return;
    }
    if (paused) return;
    frozenMsRef.current = null;
    if (sinceMs != null && Number.isFinite(sinceMs)) {
      fallbackStartRef.current = null;
    } else if (fallbackStartRef.current === null) {
      fallbackStartRef.current = Date.now();
    }
  }, [active, paused, sinceMs]);

  if (!active) return undefined;

  const anchor =
    sinceMs != null && Number.isFinite(sinceMs)
      ? sinceMs
      : (fallbackStartRef.current ?? tickNow);

  if (paused) {
    if (frozenMsRef.current === null) {
      frozenMsRef.current = Math.max(0, Date.now() - anchor);
    }
    return formatSeconds(frozenMsRef.current);
  }

  return formatSeconds(Math.max(0, Math.max(tickNow, Date.now()) - anchor));
}
