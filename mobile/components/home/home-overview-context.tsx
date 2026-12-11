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

type HomeOverviewContextValue = {
  readonly pages: typeof HOME_OVERVIEW_PAGES;
  readonly index: number;
  readonly page: HomeOverviewPage;
  /** Update logical page. */
  readonly setIndex: (
    next: number,
    source?: "title" | "body" | "tap",
  ) => void;
};

type Listener = () => void;

/**
 * Module store — the drawer and the home screen do not share a React parent,
 * so the selected tab lives here instead of in context.
 */
let overviewIndex = 0;
const listeners = new Set<Listener>();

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

function setOverviewIndex(next: number): void {
  const clamped = clampIndex(next);
  if (clamped === overviewIndex) return;
  overviewIndex = clamped;
  emit();
}

/** Reset to New chat (tests). Do not call on every home mount — drawer jumps set index first. */
export function resetHomeOverviewIndex(): void {
  if (overviewIndex === 0) return;
  overviewIndex = 0;
  emit();
}

/** Drawer / deep-link: jump to a page key. */
export function setHomeOverviewPage(
  key: HomeOverviewPage,
  _source: "title" | "body" | "tap" = "tap",
): void {
  setOverviewIndex(homeOverviewIndexForKey(key));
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
    (next: number, _source: "title" | "body" | "tap" = "tap") => {
      setOverviewIndex(next);
    },
    [],
  );

  return useMemo(
    (): HomeOverviewContextValue => ({
      pages: HOME_OVERVIEW_PAGES,
      index,
      page: HOME_OVERVIEW_PAGES[index]!.key,
      setIndex,
    }),
    [index, setIndex],
  );
}

/** Always available — same store as `useHomeOverview`. */
export function useHomeOverviewOptional(): HomeOverviewContextValue {
  return useHomeOverview();
}
