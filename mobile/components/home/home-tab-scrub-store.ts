import { useSyncExternalStore } from "react";

import type { HomeOverviewPage } from "@/components/home/home-overview-pages";

export type TabScrubState = {
  /** True while holding (>=140ms) or horizontally scrubbing across tabs. */
  readonly active: boolean;
  /** Currently hovered tab key while scrubbing, or null when idle. */
  readonly hoveredPage: HomeOverviewPage | null;
  /** Most recently hovered tab key, retained through the overlay fade-out. */
  readonly lastHoveredPage: HomeOverviewPage;
  /**
   * True when hovering the already-visible home tab on `/`.
   * Overlay drops to a light dim over the live screen instead of the solid icon preview.
   */
  readonly onCommittedPage: boolean;
};

const IDLE_STATE: TabScrubState = {
  active: false,
  hoveredPage: null,
  lastHoveredPage: "chat",
  onCommittedPage: false,
};

let currentState: TabScrubState = IDLE_STATE;
let currentHoveredIndex = 0;
let suppressNextPress = false;
let clearSuppressTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getTabScrubState(): TabScrubState {
  return currentState;
}

export function getTabScrubHoveredIndex(): number {
  return currentHoveredIndex;
}

export function isTabScrubPressSuppressed(): boolean {
  return suppressNextPress;
}

export function startTabScrubSession(input: {
  readonly hoveredIndex: number;
  readonly hoveredPage: HomeOverviewPage;
  readonly onCommittedPage: boolean;
}): void {
  if (clearSuppressTimer) {
    clearTimeout(clearSuppressTimer);
    clearSuppressTimer = null;
  }
  suppressNextPress = true;
  currentHoveredIndex = input.hoveredIndex;
  setTabScrubState({
    active: true,
    hoveredPage: input.hoveredPage,
    lastHoveredPage: input.hoveredPage,
    onCommittedPage: input.onCommittedPage,
  });
}

export function updateTabScrubSession(input: {
  readonly hoveredIndex: number;
  readonly hoveredPage: HomeOverviewPage;
  readonly onCommittedPage: boolean;
}): void {
  currentHoveredIndex = input.hoveredIndex;
  setTabScrubState({
    active: true,
    hoveredPage: input.hoveredPage,
    lastHoveredPage: input.hoveredPage,
    onCommittedPage: input.onCommittedPage,
  });
}

export function endTabScrubSession(): void {
  setTabScrubState({
    active: false,
    hoveredPage: null,
    lastHoveredPage: currentState.lastHoveredPage,
    onCommittedPage: false,
  });
  if (clearSuppressTimer) {
    clearTimeout(clearSuppressTimer);
  }
  clearSuppressTimer = setTimeout(() => {
    clearSuppressTimer = null;
    suppressNextPress = false;
  }, 0);
}

export function setTabScrubState(next: TabScrubState): void {
  if (
    currentState.active === next.active &&
    currentState.hoveredPage === next.hoveredPage &&
    currentState.lastHoveredPage === next.lastHoveredPage &&
    currentState.onCommittedPage === next.onCommittedPage
  ) {
    return;
  }
  currentState = next;
  emit();
}

export function resetTabScrubState(): void {
  if (clearSuppressTimer) {
    clearTimeout(clearSuppressTimer);
    clearSuppressTimer = null;
  }
  suppressNextPress = false;
  currentHoveredIndex = 0;
  setTabScrubState(IDLE_STATE);
}

/** Whether `hoveredPage` is the already-visible page on the current route. */
export function isCommittedHomePage(
  pathname: string,
  committedPage: HomeOverviewPage,
  hoveredPage: HomeOverviewPage,
): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  return path === "/" && committedPage === hoveredPage;
}

export function useTabScrubState(): TabScrubState {
  return useSyncExternalStore(subscribe, getTabScrubState, getTabScrubState);
}
