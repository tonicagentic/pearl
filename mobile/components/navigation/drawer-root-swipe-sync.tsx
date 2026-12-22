import { useLayoutEffect } from "react";
import { usePathname } from "expo-router";

import { usePearlDrawerState } from "@/components/navigation/drawer-context";
import { isRootTabOverviewPath } from "@/src/root-tab-drawer-swipe";

/**
 * On tab-root overviews (Home, Projects, Feed, Workspace), widen the drawer
 * swipe hit area across the full scene. Pushed stacks disable swipe via
 * {@link useLockDrawerSwipeOnStackBack}.
 */
export function DrawerRootSwipeSync() {
  const pathname = usePathname();
  const { swipeEnabled, setSwipeEdgeFullWidth } = usePearlDrawerState();

  useLayoutEffect(() => {
    setSwipeEdgeFullWidth(
      swipeEnabled && isRootTabOverviewPath(pathname),
    );
    return () => setSwipeEdgeFullWidth(false);
  }, [pathname, setSwipeEdgeFullWidth, swipeEnabled]);

  return null;
}