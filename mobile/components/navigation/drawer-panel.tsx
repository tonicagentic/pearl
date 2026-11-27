import { useCallback } from "react";
import {
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSharedValue } from "react-native-reanimated";

import { ChatHistoryContent } from "@/components/history/chat-history-content";
import {
  useDrawerSettleHaptic,
  usePearlDrawer,
} from "@/components/navigation/drawer-context";
import {
  DrawerNavHeader,
  useDrawerNavHeaderInset,
} from "@/components/navigation/drawer-nav-header";
import { DrawerPrimaryLinks } from "@/components/navigation/drawer-primary-links";
import { DrawerProjectsSection } from "@/components/navigation/drawer-projects-section";
import {
  DRAWER_EDGE,
  DrawerSectionLabel,
} from "@/components/navigation/drawer-rows";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { usePearlDrawerBackground } from "@/src/navigation-theme";

type DrawerPanelNav = {
  closeDrawer?: () => void;
};

/**
 * ChatGPT-style drawer: frosted header over scrolling nav + recent chats.
 */
export function DrawerPanel({
  navigation,
}: {
  readonly navigation?: DrawerPanelNav;
} = {}) {
  useDrawerSettleHaptic();
  const insets = useSafeAreaInsets();
  const {
    closeDrawer: closePearlDrawer,
    onSelectChatFromDrawer,
    notifyChatSelectedFromDrawer,
  } = usePearlDrawer();
  const closeDrawer = useCallback(() => {
    if (navigation?.closeDrawer) {
      navigation.closeDrawer();
      return;
    }
    closePearlDrawer();
  }, [navigation, closePearlDrawer]);
  const openChatFromDrawer = useCallback(
    async (chatId: string) => {
      // Close immediately via drawerContent navigation (hook close can miss
      // here), then select + route.
      closeDrawer();
      await onSelectChatFromDrawer(chatId);
    },
    [closeDrawer, onSelectChatFromDrawer],
  );
  const { isAnonymous } = useAuth();
  const { newChat } = useActiveChat();
  const drawerBackground = usePearlDrawerBackground();
  const headerInset = useDrawerNavHeaderInset();
  const listBottomInset = Math.max(insets.bottom, 12);
  const scrollY = useSharedValue(0);
  const onListScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.value = event.nativeEvent.contentOffset.y;
    },
    [scrollY],
  );

  const go = useCallback(
    (href: string, options?: { readonly withAnchor?: boolean }) => {
      closeDrawer();
      requestAnimationFrame(() => {
        if (options?.withAnchor) {
          router.push(href as never, { withAnchor: true });
          return;
        }
        router.navigate(href as never);
      });
    },
    [closeDrawer],
  );

  const openNewChat = useCallback(() => {
    closeDrawer();
    if (isAnonymous) {
      requestAnimationFrame(() => {
        router.push("/sign-in");
      });
      return;
    }
    // Force the Chat tab (Overview is only via the home switcher).
    notifyChatSelectedFromDrawer({ tab: "pearl" });
    newChat();
    requestAnimationFrame(() => {
      router.navigate("/");
    });
  }, [closeDrawer, isAnonymous, newChat, notifyChatSelectedFromDrawer]);

  const openProfile = useCallback(() => {
    if (isAnonymous) {
      closeDrawer();
      requestAnimationFrame(() => {
        router.push("/sign-in");
      });
      return;
    }
    // Keep the drawer open under the Settings full-screen modal.
    router.push("/settings");
  }, [closeDrawer, isAnonymous]);

  const openSeeAll = useCallback(() => {
    go("/history");
  }, [go]);

  const scrollingHeader = (
    <View style={styles.navBlock}>
      <DrawerPrimaryLinks onNewChat={openNewChat} onNavigate={go} />
      <DrawerProjectsSection closeDrawer={closeDrawer} onNavigate={go} />
      <DrawerSectionLabel>Recent chats</DrawerSectionLabel>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: drawerBackground }}>
      {/* List first — BlurView must mount after scrolling content to sample it. */}
      <ChatHistoryContent
        chrome="drawer"
        onOpenChat={openChatFromDrawer}
        onSeeAll={openSeeAll}
        drawerHeader={scrollingHeader}
        contentTopInset={headerInset}
        contentBottomInset={listBottomInset}
        onScroll={onListScroll}
      />
      <DrawerNavHeader onProfilePress={openProfile} scrollY={scrollY} />
    </View>
  );
}

const styles = StyleSheet.create({
  navBlock: {
    paddingHorizontal: DRAWER_EDGE,
    paddingBottom: 4,
    gap: 1,
  },
});
