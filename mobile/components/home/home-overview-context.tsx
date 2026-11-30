import {
  useCallback,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  HOME_OVERVIEW_PAGE_COUNT,
  HOME_OVERVIEW_PAGES,
  homeOverviewIndexForKey,
  type HomeOverviewPage,
} from "@/components/home/home-overview-pages";

type ScrollToIndex = (index: number, animated: boolean) => void;

type HomeOverviewContextValue = {
  readonly pages: typeof HOME_OVERVIEW_PAGES;
  readonly index: number;
  readonly page: HomeOverviewPage;
  /** Update logical page; optionally drive the other carousel. */
  readonly setIndex: (
    next: number,
    source?: "title" | "body" | "tap",
  ) => void;
  readonly registerBodyScroller: (scrollTo: ScrollToIndex | null) => void;
  readonly registerTitleScroller: (scrollTo: ScrollToIndex | null) => void;
};

type Listener = () => void;

/**
 * Module store — React Navigation mounts `headerTitle` outside the screen
 * tree, so a React context under MailHomeScreen never reaches the title
 * carousel. Title + body share this store instead.
 */
let overviewIndex = 0;
const listeners = new Set<Listener>();
let bodyScroller: ScrollToIndex | null = null;
let titleScroller: ScrollToIndex | null = null;

function clampIndex(value: number): number {
  if (HOME_OVERVIEW_PAGE_COUNT <= 0) return 0;
  return (
    ((value % HOME_OVERVIEW_PAGE_COUNT) + HOME_OVERVIEW_PAGE_COUNT) %
    HOME_OVERVIEW_PAGE_COUNT
  );
}

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getOverviewIndex(): number {
  return overviewIndex;
}

function setOverviewIndex(
  next: number,
  source: "title" | "body" | "tap" = "tap",
): void {
  const clamped = clampIndex(next);
  if (clamped !== overviewIndex) {
    overviewIndex = clamped;
    emit();
  }
  if (source !== "body") {
    bodyScroller?.(clamped, true);
  }
  if (source !== "title") {
    titleScroller?.(clamped, true);
  }
}

function registerBodyScroller(scrollTo: ScrollToIndex | null): void {
  bodyScroller = scrollTo;
}

function registerTitleScroller(scrollTo: ScrollToIndex | null): void {
  titleScroller = scrollTo;
}

/** Reset to Today (tests). Do not call on every home mount — drawer jumps set index first. */
export function resetHomeOverviewIndex(): void {
  if (overviewIndex === 0) return;
  overviewIndex = 0;
  emit();
}

/** Drawer / deep-link: jump to a page key (drives title + body scrollers). */
export function setHomeOverviewPage(
  key: HomeOverviewPage,
  source: "title" | "body" | "tap" = "tap",
): void {
  setOverviewIndex(homeOverviewIndexForKey(key), source);
}

/**
 * Optional mount boundary for MailHome. State lives in the module store so the
 * nav header portal and drawer can sync without React context ancestry.
 */
export function HomeOverviewProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  return <>{children}</>;
}

export function useHomeOverview(): HomeOverviewContextValue {
  const index = useSyncExternalStore(
    subscribe,
    getOverviewIndex,
    getOverviewIndex,
  );

  const setIndex = useCallback(
    (next: number, source: "title" | "body" | "tap" = "tap") => {
      setOverviewIndex(next, source);
    },
    [],
  );

  const registerBody = useCallback((scrollTo: ScrollToIndex | null) => {
    registerBodyScroller(scrollTo);
  }, []);

  const registerTitle = useCallback((scrollTo: ScrollToIndex | null) => {
    registerTitleScroller(scrollTo);
  }, []);

  return useMemo(
    (): HomeOverviewContextValue => ({
      pages: HOME_OVERVIEW_PAGES,
      index,
      page: HOME_OVERVIEW_PAGES[index]!.key,
      setIndex,
      registerBodyScroller: registerBody,
      registerTitleScroller: registerTitle,
    }),
    [index, registerBody, registerTitle, setIndex],
  );
}

/** Always available — same store as `useHomeOverview`. */
export function useHomeOverviewOptional(): HomeOverviewContextValue {
  return useHomeOverview();
}
