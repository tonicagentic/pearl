import { useCallback, useDeferredValue, useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { LegendList } from "@legendapp/list/react-native";
import { useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import {
  Building2Icon,
  ClipboardCheckIcon,
  FileTextIcon,
  UserIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import {
  hubScrollInsetAdjustment,
  hubListContentBottom,
} from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { fetchBusinesses, type BusinessHubListItem } from "@/src/businesses-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { drawerBusinessHref } from "@/src/overview-ui";

function BusinessRow({
  hub,
  href,
  className,
}: {
  readonly hub: BusinessHubListItem;
  readonly href: string;
  readonly className?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className={`overflow-hidden rounded-2xl border border-border bg-card px-4 py-3 active:opacity-85 ${className ?? ""}`}
      onPress={() => router.push(href as never)}
    >
      <View>
        <Text variant="detail" weight="medium">{hub.name}</Text>
        <Text variant="secondary">
          {[hub.taxClass, hub.formationState, `${hub.checklistPercent}% setup`, `${hub.memberCount} related`]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        <Text variant="caption" tone="muted">
          {hub.nextObligationDue ? `Next due ${hub.nextObligationDue}` : "No upcoming filing due"}
        </Text>
      </View>
    </Pressable>
  );
}

export function BusinessesHubBody({
  scrollable = false,
  searchQuery = "",
  searchActive = false,
  businessHref = drawerBusinessHref,
  contentBottom,
  contentTop,
  onCreateBusiness,
}: {
  readonly scrollable?: boolean;
  readonly searchQuery?: string;
  readonly searchActive?: boolean;
  readonly businessHref?: (businessId: string) => string;
  readonly contentBottom?: number;
  readonly contentTop?: number;
  readonly onCreateBusiness?: () => void;
} = {}) {
  const { offline } = useNetworkStatus();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as string | undefined;
  const query = useQuery({
    queryKey: queryKeys.businesses,
    queryFn: fetchBusinesses,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  const { isStale, refetch } = query;
  useFocusEffect(
    useCallback(() => {
      if (isStale && !offline) {
        void refetch({ cancelRefetch: false });
      }
    }, [isStale, offline, refetch]),
  );

  const hubs = query.data ?? null;
  const showError = showQueryErrorBanner(offline, query.error);
  const q = useDeferredValue(searchQuery).trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!hubs) return hubs;
    if (!searchActive || !q) return hubs;
    return hubs.filter((hub) =>
      hub.name.toLowerCase().includes(q) ||
      (hub.formationState ?? "").toLowerCase().includes(q),
    );
  }, [hubs, q, searchActive]);

  const banner = showError ? (
    <RetryBanner
      className={scrollable ? "mx-5 my-3" : "mb-3"}
      message={queryErrorMessage(query.error, "Failed to load businesses.")}
      onPress={() => void query.refetch()}
    />
  ) : null;

  if (offline && hubs === null && !query.isFetching) {
    return (
      <View className={scrollable ? "flex-1 px-5 pt-2" : "py-2"}>
        <ErrorState variant="offline" compact className="mt-2" />
      </View>
    );
  }

  if (hubs === null && query.isPending) {
    return (
      <View className={scrollable ? "flex-1 items-center justify-center" : "py-6"}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {banner}
        <ActivityIndicator color={placeholderColor ?? undefined} />
      </View>
    );
  }

  if (hubs === null && showError) {
    return (
      <View className={scrollable ? "flex-1" : undefined}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {banner}
      </View>
    );
  }

  if ((filtered?.length ?? 0) === 0) {
    const empty = searchActive && q.length > 0 ? (
      <EmptyState text={`No businesses match “${q}”.`} />
    ) : (
      <BusinessesEmptyState
        onCreate={onCreateBusiness}
      />
    );
    if (scrollable) {
      return (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: contentTop,
            paddingBottom: contentBottom ?? hubListContentBottom({ withFab: false }),
          }}
          contentInsetAdjustmentBehavior={hubScrollInsetAdjustment(contentTop)}
          showsVerticalScrollIndicator={false}
        >
          <OfflineBanner compact className="px-0" />
          {banner}
          {empty}
        </ScrollView>
      );
    }
    return <View>{empty}</View>;
  }

  if (scrollable) {
    const header = (
      <View>
        <OfflineBanner compact className="px-0" />
        {banner}
      </View>
    );
    return (
      <LegendList
        data={filtered ?? []}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => {
          const isLast = index === (filtered?.length ?? 0) - 1;
          return (
            <BusinessRow
              hub={item}
              href={businessHref(item.id)}
              className={isLast ? "" : "mb-3"}
            />
          );
        }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: contentTop,
          paddingBottom: contentBottom ?? hubListContentBottom({ withFab: false }),
        }}
        ListHeaderComponent={header}
      />
    );
  }

  return (
    <View>
      <OfflineBanner compact className="px-0" />
      {banner}
      <View className="gap-3">
        {(filtered ?? []).map((hub) => (
          <BusinessRow key={hub.id} hub={hub} href={businessHref(hub.id)} />
        ))}
      </View>
    </View>
  );
}

const BUSINESS_CAPABILITIES: readonly {
  readonly title: string;
  readonly detail: string;
  readonly icon: LucideIcon;
}[] = [
  {
    title: "LLC records",
    detail: "Formation, ownership, and registration documents",
    icon: Building2Icon,
  },
  {
    title: "Compliance",
    detail: "Annual reports, requirements, and due dates",
    icon: ClipboardCheckIcon,
  },
  {
    title: "Vendors",
    detail: "Payees, W-9s, and contractor records",
    icon: UserIcon,
  },
  {
    title: "Tax forms",
    detail: "1099 readiness and filing documents",
    icon: FileTextIcon,
  },
];

function BusinessesEmptyState({
  onCreate,
}: {
  readonly onCreate?: () => void;
}) {
  return (
    <View
      className="justify-center gap-6 px-5 pt-4 pb-20"
      style={{ flexGrow: 1 }}
    >
      <View className="items-center gap-2 px-2">
        <Text
          accessibilityRole="header"
          variant="title"
          weight="semibold"
          className="text-center"
        >
          Run your business in one place
        </Text>
        <Text
          variant="body"
          tone="muted"
          className="max-w-[330px] text-center leading-[22px]"
        >
          Keep registrations, reporting requirements, vendors, and tax forms
          organized around each business.
        </Text>
      </View>

      <View className="gap-3">
        {[0, 2].map((start) => (
          <View key={start} className="flex-row gap-3">
            {BUSINESS_CAPABILITIES.slice(start, start + 2).map((capability) => (
              <View
                key={capability.title}
                className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4"
                style={{ minHeight: 142 }}
              >
                <View className="bg-muted size-10 items-center justify-center rounded-2xl">
                  <Icon
                    as={capability.icon}
                    className="size-5 text-foreground"
                  />
                </View>
                <View className="mt-4 gap-1">
                  <Text variant="detail" weight="semibold">
                    {capability.title}
                  </Text>
                  <Text
                    variant="caption"
                    tone="muted"
                    className="leading-4"
                  >
                    {capability.detail}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ))}
      </View>

      {onCreate ? (
        <Button
          label="Create business hub"
          variant="quiet"
          onPress={onCreate}
        />
      ) : null}
    </View>
  );
}
