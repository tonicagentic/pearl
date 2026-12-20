import { useEffect, useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpenIcon,
  ChevronRightIcon,
  ListChecksIcon,
  FileTextIcon,
  FolderKanbanIcon,
  LibraryIcon,
  WalletIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HubScrollTopFade } from "@/components/home/hub-scroll-top-fade";
import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import {
  fetchFinanceAccounts,
  fetchFinancesTransactions,
  fetchMonthSpendSummary,
} from "@/src/finances-client";
import { formatChatUpdatedAt } from "@/src/format-chat-updated-at";
import { fetchAllNotes } from "@/src/notes-client";
import { fetchProjects } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { homeHubContentPaddingTop } from "@/components/ui/hub-list-padding";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";
const FINANCES_PREFETCH_STALE_MS = 5 * 60_000;

type WorkspaceTileKey =
  | "library"
  | "wiki"
  | "responsibilities"
  | "businesses"
  | "finances";

type MoreCard = {
  readonly key: WorkspaceTileKey;
  readonly label: string;
  readonly href: string;
  readonly Icon: LucideIcon;
  readonly iconClassName: string;
};

type RecentJumpItem = {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly updatedAt: string;
  readonly href: string;
  readonly Icon: LucideIcon;
};

/** Workspace tab: two-column destination tiles + recent jump-back list. */
export function HomeMoreView() {
  const { signedIn, isAnonymous } = useAuth();
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = homeHubContentPaddingTop(headerHeight);
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;
  const authed = signedIn && !isAnonymous;

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: authed,
  });

  const notesQuery = useQuery({
    queryKey: queryKeys.notes,
    queryFn: fetchAllNotes,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: authed,
  });

  const financesAccountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: FINANCES_PREFETCH_STALE_MS,
    enabled: FINANCES_ENABLED && authed,
  });

  // Warm the Finances current-month summary + recent transactions cache so
  // tapping Finances renders immediately.
  useEffect(() => {
    if (!FINANCES_ENABLED || !authed) return;
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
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
  }, [authed, queryClient]);

  const cards = useMemo((): readonly MoreCard[] => {
    const list: MoreCard[] = [
      {
        key: "library",
        label: "Library",
        href: "/more/library",
        Icon: LibraryIcon,
        iconClassName: "text-sky-400",
      },
      {
        key: "wiki",
        label: "Wiki",
        href: "/more/wiki",
        Icon: BookOpenIcon,
        iconClassName: "text-violet-400",
      },
      {
        key: "responsibilities",
        label: "Responsibilities",
        href: "/more/responsibilities",
        Icon: ListChecksIcon,
        iconClassName: "text-amber-400",
      },
      {
        key: "businesses",
        label: "Businesses",
        href: "/more/businesses",
        Icon: FolderKanbanIcon,
        iconClassName: "text-cyan-400",
      },
    ];

    if (FINANCES_ENABLED) {
      list.push({
        key: "finances",
        label: "Finances",
        href: "/more/finances",
        Icon: WalletIcon,
        iconClassName: "text-emerald-400",
      });
    }

    return list;
  }, []);

  const rows = useMemo(() => {
    const out: MoreCard[][] = [];
    for (let i = 0; i < cards.length; i += 2) {
      out.push(cards.slice(i, i + 2));
    }
    return out;
  }, [cards]);

  const recentItems = useMemo((): readonly RecentJumpItem[] => {
    if (!authed) return [];
    const items: RecentJumpItem[] = [];
    for (const p of (projectsQuery.data ?? []).slice(0, 3)) {
      items.push({
        id: `project:${p.id}`,
        title: p.name,
        kind: "Project",
        updatedAt: p.updatedAt,
        href: `/project/${encodeURIComponent(p.id)}`,
        Icon: FolderKanbanIcon,
      });
    }
    for (const n of (notesQuery.data ?? []).slice(0, 3)) {
      items.push({
        id: `note:${n.id}`,
        title: n.title || "Untitled note",
        kind: n.projectName ? `Note · ${n.projectName}` : "Note",
        updatedAt: n.updatedAt,
        href: `/note/${encodeURIComponent(n.id)}`,
        Icon: FileTextIcon,
      });
    }
    return items
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
      .slice(0, 4);
  }, [authed, notesQuery.data, projectsQuery.data]);

  return (
    <View className="flex-1">
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{
          paddingTop: top,
          paddingBottom: bottom,
          paddingHorizontal: 20,
          gap: 12,
        }}
      >
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} className="flex-row justify-between">
          {row.map((item) => (
            <Pressable
              key={item.href}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={() => router.push(item.href as never)}
              className="min-h-[88px] min-w-0 gap-3 rounded-[20px] border-border bg-card p-4 active:bg-muted"
              style={{ width: "48.5%", borderWidth: StyleSheet.hairlineWidth }}
            >
              <Icon as={item.Icon} size={24} className={item.iconClassName} />
              <Text variant="label" weight="medium">
                {item.label}
              </Text>
            </Pressable>
          ))}
          {row.length === 1 ? <View style={{ width: "48.5%" }} /> : null}
        </View>
      ))}

      {recentItems.length > 0 ? (
        <View className="mt-3 gap-2">
          <SectionLabel className="px-1">
            Continue where you left off
          </SectionLabel>
          <View className="overflow-hidden rounded-[20px] border-border bg-card" style={{ borderWidth: StyleSheet.hairlineWidth }}>
            {recentItems.map((item, idx) => {
              const when = formatChatUpdatedAt(item.updatedAt);
              return (
                <View key={item.id}>
                  {idx > 0 ? (
                    <View
                      className="ml-[60px] bg-border"
                      style={{ height: StyleSheet.hairlineWidth }}
                    />
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${item.title}, ${item.kind}`}
                    onPress={() => router.push(item.href as never)}
                    className="flex-row items-center gap-3 px-4 py-3 active:bg-muted/50"
                  >
                    <View className="size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                      <Icon
                        as={item.Icon}
                        size={17}
                        className="text-foreground"
                      />
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text
                        variant="detail"
                        weight="medium"
                        numberOfLines={2}
                      >
                        {item.title}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {when ? `${item.kind} · ${when}` : item.kind}
                      </Text>
                    </View>
                    <Icon
                      as={ChevronRightIcon}
                      size={16}
                      className="shrink-0 text-muted-foreground/60"
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
      </ScrollView>
      <HubScrollTopFade height={HOME_TAB_BAR_FADE} />
    </View>
  );
}
