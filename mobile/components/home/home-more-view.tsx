import { useEffect } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  BookOpenIcon,
  FolderKanbanIcon,
  LibraryIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import {
  fetchFinanceAccounts,
  fetchFinancesTransactions,
  fetchMonthSpendSummary,
} from "@/src/finances-client";
import { queryKeys } from "@/src/query-client";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

const FINANCES_PREFETCH_STALE_MS = 5 * 60_000;

type MoreCard = {
  readonly label: string;
  readonly href: string;
  readonly Icon: LucideIcon;
};

const MORE_CARDS: readonly MoreCard[] = [
  {
    label: "Projects",
    href: "/more/projects",
    Icon: FolderKanbanIcon,
  },
  {
    label: "Library",
    href: "/more/library",
    Icon: LibraryIcon,
  },
  {
    label: "Wiki",
    href: "/more/wiki",
    Icon: BookOpenIcon,
  },
  ...(FINANCES_ENABLED
    ? ([
        {
          label: "Finances",
          href: "/more/finances",
          Icon: WalletIcon,
        },
      ] as const)
    : []),
];

const MORE_ROWS: readonly (readonly MoreCard[])[] = (() => {
  const rows: MoreCard[][] = [];
  for (let i = 0; i < MORE_CARDS.length; i += 2) {
    rows.push(MORE_CARDS.slice(i, i + 2));
  }
  return rows;
})();

/** More tab: two-column tile grid for each workspace that is not a home tab. */
export function HomeMoreView() {
  const { signedIn, isAnonymous } = useAuth();
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = headerHeight + 8;
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;

  // Warm the Finances accounts + current-month summary cache as soon as the
  // user opens the More tab so tapping Finances renders immediately.
  useEffect(() => {
    if (!FINANCES_ENABLED || !signedIn || isAnonymous) return;
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    void queryClient.prefetchQuery({
      queryKey: queryKeys.financesAccounts,
      queryFn: fetchFinanceAccounts,
      staleTime: FINANCES_PREFETCH_STALE_MS,
    });
    void queryClient.prefetchQuery({
      queryKey: queryKeys.financesMonth(year, month),
      queryFn: () => fetchMonthSpendSummary({ year, month }),
      staleTime: FINANCES_PREFETCH_STALE_MS,
    });
    void queryClient.prefetchQuery({
      queryKey: queryKeys.financesTransactions("limit=5"),
      queryFn: () =>
        fetchFinancesTransactions(new URLSearchParams("limit=5")),
      staleTime: FINANCES_PREFETCH_STALE_MS,
    });
  }, [isAnonymous, queryClient, signedIn]);

  return (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingTop: top,
        paddingBottom: bottom,
        paddingHorizontal: 20,
        gap: 12,
      }}
    >
      {MORE_ROWS.map((row, rowIndex) => (
        <View key={rowIndex} className="flex-row gap-3">
          {row.map((item) => (
            <Pressable
              key={item.href}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={() => router.push(item.href as never)}
              className="min-h-[100px] flex-1 justify-between rounded-[20px] bg-card p-[18px] active:opacity-70"
            >
              <Icon as={item.Icon} size={22} className="text-foreground" />
              <Text variant="label">{item.label}</Text>
            </Pressable>
          ))}
          {row.length === 1 ? <View className="flex-1" /> : null}
        </View>
      ))}
    </ScrollView>
  );
}
