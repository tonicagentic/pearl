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
import { useStableHeaderHeight } from "@/src/use-stable-header-height";
import { fetchResponsibilities } from "@/src/responsibilities-client";
import { fetchWikiBootstrap } from "@/src/wiki-client";

const FINANCES_PREFETCH_STALE_MS = 5 * 60_000;

type WorkspaceTileKey = "projects" | "library" | "wiki" | "responsibilities" | "finances";

type MoreCard = {
  readonly key: WorkspaceTileKey;
  readonly label: string;
  readonly href: string;
  readonly Icon: LucideIcon;
  readonly badge?: string;
  readonly subtitle: string;
};

type RecentJumpItem = {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly updatedAt: string;
  readonly href: string;
  readonly Icon: LucideIcon;
};

/** Workspace tab: live two-column tile grid with counts + recent jump-back list. */
export function HomeMoreView() {
  const { signedIn, isAnonymous } = useAuth();
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = headerHeight + 8;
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

  const wikiQuery = useQuery({
    queryKey: queryKeys.wiki,
    queryFn: async () => (await fetchWikiBootstrap()).pages,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: authed,
  });
  const responsibilitiesQuery = useQuery({
    queryKey: queryKeys.responsibilities,
    queryFn: ({ signal }) => fetchResponsibilities(signal),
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
    const projects = projectsQuery.data ?? [];
    const activeProjects = projects.filter(
      (p) => p.status !== "completed" && p.status !== "canceled",
    );
    const notes = notesQuery.data ?? [];
    const wikiPages = Array.isArray(wikiQuery.data) ? wikiQuery.data : [];
    const feeds = financesAccountsQuery.data?.feeds ?? [];

    const latestProject = activeProjects[0] ?? projects[0];
    const latestNote = notes[0];
    const latestWiki = wikiPages[0];

    const list: MoreCard[] = [
      {
        key: "projects",
        label: "Projects",
        href: "/more/projects",
        Icon: FolderKanbanIcon,
        badge:
          projectsQuery.data !== undefined
            ? activeProjects.length === 1
              ? "1 active"
              : `${activeProjects.length} active`
            : undefined,
        subtitle: latestProject
          ? latestProject.name
          : "Organize goals, tasks & chats",
      },
      {
        key: "library",
        label: "Library",
        href: "/more/library",
        Icon: LibraryIcon,
        badge:
          notesQuery.data !== undefined
            ? notes.length === 1
              ? "1 note"
              : `${notes.length} notes`
            : undefined,
        subtitle: latestNote ? latestNote.title : "Notes, files & quotes",
      },
      {
        key: "wiki",
        label: "Wiki",
        href: "/more/wiki",
        Icon: BookOpenIcon,
        badge:
          wikiQuery.data !== undefined
            ? wikiPages.length === 1
              ? "1 page"
              : `${wikiPages.length} pages`
            : undefined,
        subtitle: latestWiki ? latestWiki.title : "Personal knowledge base",
      },
      {
        key: "responsibilities",
        label: "Responsibilities",
        href: "/more/responsibilities",
        Icon: ListChecksIcon,
        badge:
          responsibilitiesQuery.data !== undefined
            ? responsibilitiesQuery.data.areas.length === 1
              ? "1 area"
              : `${responsibilitiesQuery.data.areas.length} areas`
            : undefined,
        subtitle: "Areas, routines, and checklists",
      },
    ];

    if (FINANCES_ENABLED) {
      list.push({
        key: "finances",
        label: "Finances",
        href: "/more/finances",
        Icon: WalletIcon,
        badge:
          financesAccountsQuery.data !== undefined
            ? feeds.length === 0
              ? "Set up"
              : feeds.length === 1
                ? "1 bank"
                : `${feeds.length} banks`
            : undefined,
        subtitle:
          feeds.length > 0
            ? "Spending, cashflow & tax"
            : "Connect accounts & track spend",
      });
    }

    return list;
  }, [
    financesAccountsQuery.data,
    notesQuery.data,
    projectsQuery.data,
    responsibilitiesQuery.data,
    wikiQuery.data,
  ]);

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
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} className="flex-row gap-3">
          {row.map((item) => (
            <Pressable
              key={item.href}
              accessibilityRole="button"
              accessibilityLabel={
                item.badge ? `${item.label}, ${item.badge}` : item.label
              }
              onPress={() => router.push(item.href as never)}
              accessibilityHint={item.subtitle}
              className="min-h-[112px] min-w-0 flex-1 justify-between gap-3 rounded-[20px] border-border bg-card p-4 active:bg-muted"
              style={{ borderWidth: StyleSheet.hairlineWidth }}
            >
              <View className="flex-row items-center justify-between gap-2">
                <Icon as={item.Icon} size={22} className="text-foreground" />
                {item.badge ? (
                  <View className="shrink rounded-full bg-muted px-2 py-0.5">
                    <Text
                      variant="caption"
                      tone="muted"
                      weight="medium"
                      className="tabular-nums"
                      numberOfLines={1}
                    >
                      {item.badge}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View className="gap-0.5">
                <Text variant="label" weight="medium">
                  {item.label}
                </Text>
                <Text variant="caption" tone="muted">
                  {item.subtitle}
                </Text>
              </View>
            </Pressable>
          ))}
          {row.length === 1 ? <View className="flex-1" /> : null}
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
  );
}
