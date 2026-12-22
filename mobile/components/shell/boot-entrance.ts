import { useState } from "react";

/**
 * Cold-launch entrance coordination.
 *
 * `BootReveal` marks the boot start as it mounts (once per cold JS
 * launch; it sits outside the auth-zone Stack remount, so sign-in and
 * in-session navigation never re-arm it). Home items that mount within
 * the window play the staggered post-splash entrance; anything that
 * mounts later — tab switches, new chats, restored threads — renders
 * instantly with its normal behavior.
 */
export const BOOT_ENTRANCE_WINDOW_MS = 1200;

/** Delay before the greeting fades/rises in (veil is lifting by then). */
export const BOOT_GREETING_DELAY_MS = 240;
/** Composer + tab bar share a slot so the bottom chrome lands as one. */
export const BOOT_BOTTOM_CHROME_DELAY_MS = 340;
/** Suggestion deck arrives last, like the recording's card beat. */
export const BOOT_DECK_DELAY_MS = 520;

let bootStartedAt: number | null = null;

/** Record the cold-launch start. Idempotent: only the first call arms. */
export function markBootStarted(now: number = Date.now()): void {
  if (bootStartedAt != null) return;
  bootStartedAt = now;
}

/**
 * Re-arm the same coordinated entrance for the one-time onboarding → home
 * handoff. Existing mounted onboarding views cannot replay it; newly mounted
 * home greeting, deck, composer, and tab bar share the boot choreography.
 */
export function markActivationHandoff(now: number = Date.now()): void {
  bootStartedAt = now;
}

export function isBootEntranceActive(now: number = Date.now()): boolean {
  if (bootStartedAt == null) return false;
  const elapsed = now - bootStartedAt;
  return elapsed >= 0 && elapsed <= BOOT_ENTRANCE_WINDOW_MS;
}

/** Test seam: clear the latch so each case starts from a cold launch. */
export function resetBootEntranceForTests(): void {
  bootStartedAt = null;
}

/**
 * Latched at mount: true only for components that mount inside the
 * boot window. The value never flips during the component's life, so
 * re-renders (profile resolving, deck measuring) can't replay or
 * cancel an entrance halfway.
 */
export function useBootEntrance(): boolean {
  const [active] = useState(isBootEntranceActive);
  return active;
}
