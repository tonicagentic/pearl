import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform } from "react-native";
import { router, useNavigation } from "expo-router";
import { useDrawerStatus } from "expo-router/drawer";
import * as Haptics from "expo-haptics";

import { useActiveChatActions, useChatList } from "@/src/chat-context";
import type { ChatListMode } from "@/src/chats-client";
import { tabOwnedHref } from "@/src/tab-owned-href";

type DrawerNav = {
  openDrawer?: () => void;
  closeDrawer?: () => void;
  toggleDrawer?: () => void;
  getParent?: () => DrawerNav | undefined;
};

function resolveDrawerNav(navigation: DrawerNav): DrawerNav | null {
  let current: DrawerNav | undefined = navigation;
  for (let i = 0; i < 8 && current; i += 1) {
    if (
      typeof current.openDrawer === "function" &&
      typeof current.closeDrawer === "function"
    ) {
      return current;
    }
    current = current.getParent?.();
  }
  return null;
}

type PearlDrawerContextValue = {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
  /** False while a nested stack screen that can go back is focused. */
  readonly swipeEnabled: boolean;
  readonly setSwipeEnabled: (enabled: boolean) => void;
  /** True on Home / Projects / Feed / Workspace tab roots — full-width drawer pan. */
  readonly swipeEdgeFullWidth: boolean;
  readonly setSwipeEdgeFullWidth: (enabled: boolean) => void;
};

const PearlDrawerContext = createContext<PearlDrawerContextValue | null>(null);

/**
 * Holds drawer open and swipe state. Open/close resolve from the caller's
 * navigation tree so this provider can sit above the Drawer.
 */
export function PearlDrawerProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [swipeEnabled, setSwipeEnabled] = useState(true);
  const [swipeEdgeFullWidth, setSwipeEdgeFullWidth] = useState(false);
  const value = useMemo(
    () => ({
      open,
      setOpen,
      swipeEnabled,
      setSwipeEnabled,
      swipeEdgeFullWidth,
      setSwipeEdgeFullWidth,
    }),
    [
      open,
      swipeEnabled,
      swipeEdgeFullWidth,
    ],
  );

  return (
    <PearlDrawerContext.Provider value={value}>
      {children}
    </PearlDrawerContext.Provider>
  );
}

/** Mount inside Drawer so useDrawerStatus is valid; syncs `open` to context. */
export function DrawerOpenSync() {
  const status = useDrawerStatus();
  const ctx = useContext(PearlDrawerContext);
  const open = status === "open";
  useEffect(() => {
    ctx?.setOpen(open);
  }, [ctx, open]);
  return null;
}

/** Light impact each time drawer status transitions between open and closed. */
export function useDrawerSettleHaptic() {
  const status = useDrawerStatus();
  const previousStatusRef = useRef(status);
  useEffect(() => {
    const previous = previousStatusRef.current;
    previousStatusRef.current = status;
    if (previous === status) return;
    if (Platform.OS === "web") return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [status]);
}

/** Stack gestures and the drawer navigator don't need chat subscriptions. */
export function usePearlDrawerState() {
  const ctx = useContext(PearlDrawerContext);
  if (!ctx) {
    throw new Error("Drawer state requires PearlDrawerProvider");
  }
  return ctx;
}

export function usePearlDrawer() {
  const ctx = usePearlDrawerState();
  const navigation = useNavigation() as unknown as DrawerNav;
  const { reloadChats } = useChatList();
  const { selectChat } = useActiveChatActions();

  const openDrawer = useCallback(() => {
    void reloadChats({ silent: true });
    resolveDrawerNav(navigation)?.openDrawer?.();
  }, [navigation, reloadChats]);

  const closeDrawer = useCallback(() => {
    resolveDrawerNav(navigation)?.closeDrawer?.();
  }, [navigation]);

  const toggleDrawer = useCallback(() => {
    const drawer = resolveDrawerNav(navigation);
    if (drawer?.toggleDrawer) {
      drawer.toggleDrawer();
      return;
    }
    drawer?.openDrawer?.();
  }, [navigation]);

  const onSelectChatFromDrawer = useCallback(
    async (chatId: string, _options?: { readonly mode?: ChatListMode }) => {
      const ok = await selectChat(chatId);
      if (!ok) return;
      closeDrawer();
      // navigate (not dismissTo): dismissTo emits POP_TO, which Drawer
      // routers ignore — from Projects/Tasks/etc. the action is a no-op.
      router.navigate(tabOwnedHref("/") as never);
    },
    [closeDrawer, selectChat],
  );

  return {
    openDrawer,
    closeDrawer,
    toggleDrawer,
    onSelectChatFromDrawer,
    open: ctx.open,
    swipeEnabled: ctx.swipeEnabled,
    setSwipeEnabled: ctx.setSwipeEnabled,
    openSidebar: openDrawer,
    closeSidebar: closeDrawer,
    toggleSidebar: toggleDrawer,
  };
}

/**
 * Close the drawer, then navigate on the next frame so the drawer animation
 * is not interrupted by the route change.
 */
export function navigateAfterDrawerClose(
  closeDrawer: () => void,
  href: string,
  options?: { readonly withAnchor?: boolean; readonly push?: boolean },
): void {
  closeDrawer();
  requestAnimationFrame(() => {
    const destination = tabOwnedHref(href);
    if (options?.withAnchor || options?.push) {
      router.push(destination as never, options?.withAnchor ? { withAnchor: true } : undefined);
      return;
    }
    router.navigate(destination as never);
  });
}

export function usePearlDrawerOptional() {
  const ctx = useContext(PearlDrawerContext);
  const navigation = useNavigation() as unknown as DrawerNav;
  const { reloadChats } = useChatList();
  const { selectChat } = useActiveChatActions();

  const openDrawer = useCallback(() => {
    void reloadChats({ silent: true });
    resolveDrawerNav(navigation)?.openDrawer?.();
  }, [navigation, reloadChats]);

  const closeDrawer = useCallback(() => {
    resolveDrawerNav(navigation)?.closeDrawer?.();
  }, [navigation]);

  if (!ctx) return null;

  return {
    openDrawer,
    closeDrawer,
    toggleDrawer: openDrawer,
    onSelectChatFromDrawer: async (
      chatId: string,
      _options?: { readonly mode?: ChatListMode },
    ) => {
      const ok = await selectChat(chatId);
      if (!ok) return;
      closeDrawer();
      // navigate (not dismissTo): dismissTo emits POP_TO, which Drawer
      // routers ignore — from Projects/Tasks/etc. the action is a no-op.
      router.navigate(tabOwnedHref("/") as never);
    },
    open: ctx.open,
    openSidebar: openDrawer,
    closeSidebar: closeDrawer,
    toggleSidebar: openDrawer,
  };
}

