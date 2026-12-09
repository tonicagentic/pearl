/**
 * Wall-clock upgrade to "Still connecting…" when first stream bytes are late.
 * Shared by mobile eve prepareSend and (via constants) quick-path UI.
 */

import {
  QUICK_CONNECTING_LABEL,
  QUICK_CONNECTING_LATE_MS,
  QUICK_STILL_CONNECTING_LABEL,
} from "./quick-path-ui.ts";
import {
  DEFAULT_THINKING_LABEL,
  PLANNING_NEXT_MOVES_LABEL,
} from "../stream-thinking-state.ts";
import { getWaitingLabel, setWaitingLabel } from "../waiting-label.ts";

let cancelLate: (() => void) | null = null;
let sawFirstSignal = false;

const OPAQUE_LABELS = new Set([
  PLANNING_NEXT_MOVES_LABEL,
  DEFAULT_THINKING_LABEL,
  QUICK_CONNECTING_LABEL,
  QUICK_STILL_CONNECTING_LABEL,
]);

function isOpaqueWaitingLabel(label: string): boolean {
  return OPAQUE_LABELS.has(label.trim());
}

/** Call at send / prepareSend start. */
export function beginConnectingLateWatch(
  onLate: () => void = () => {
    if (sawFirstSignal) return;
    if (!isOpaqueWaitingLabel(getWaitingLabel())) return;
    setWaitingLabel(QUICK_STILL_CONNECTING_LABEL);
  },
  ms: number = QUICK_CONNECTING_LATE_MS,
): void {
  cancelConnectingLateWatch();
  sawFirstSignal = false;
  const timer = setTimeout(() => {
    cancelLate = null;
    onLate();
  }, ms);
  cancelLate = () => clearTimeout(timer);
}

/** First text delta, tool signal, or settle — stop the late timer. */
export function noteConnectingFirstSignal(): void {
  sawFirstSignal = true;
  if (cancelLate) {
    cancelLate();
    cancelLate = null;
  }
}

export function cancelConnectingLateWatch(): void {
  if (cancelLate) {
    cancelLate();
    cancelLate = null;
  }
  sawFirstSignal = false;
}
