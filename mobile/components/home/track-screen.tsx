import { View } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { HomeOverviewPager } from "@/components/home/home-overview-pager";
import { HomeOverviewProvider } from "@/components/home/home-overview-context";
import { HomeOverviewTitleCarousel } from "@/components/home/home-overview-title-carousel";

/**
 * Empty new-chat welcome: endless Today / Projects / Goals pager.
 * Title carousel lives in ScreenChrome on real home; page variant includes
 * it inline for tests / standalone use.
 *
 * Index state is a module store (not React context) so the nav header portal
 * and body pager stay in sync.
 */
export function ChatEmptyOverview() {
  return <TrackScreen variant="welcome" />;
}

/**
 * Overview body used as the chat empty Welcome and (in tests) as a page.
 * Expects `HomeOverviewProvider` above when `variant="welcome"` (MailHomeScreen).
 * Page variant wraps its own provider + title strip.
 */
export function TrackScreen({
  variant = "page",
}: {
  readonly variant?: "page" | "welcome";
} = {}) {
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const welcome = variant === "welcome";
  const welcomeTopPad =
    headerHeight > 0 ? headerHeight + 8 : insets.top + 52;

  if (welcome) {
    return (
      <View className="w-full flex-1" style={{ flex: 1 }}>
        <HomeOverviewPager topPad={welcomeTopPad} />
      </View>
    );
  }

  return (
    <HomeOverviewProvider>
      <View style={{ flex: 1, backgroundColor }}>
        <View className="items-center py-2">
          <HomeOverviewTitleCarousel />
        </View>
        <HomeOverviewPager topPad={8} />
      </View>
    </HomeOverviewProvider>
  );
}
