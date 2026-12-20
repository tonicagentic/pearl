import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";
import { fetchBusinessHub } from "@/src/businesses-client";
import { businessChromeLeading, type BusinessEntryFrom } from "@/src/overview-ui";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { useNetworkStatus } from "@/src/network-status";

type BusinessTab = "overview" | "calendar" | "related";

const TABS: readonly PillSubnavTab<BusinessTab>[] = [
  { key: "overview", label: "Overview" },
  { key: "calendar", label: "Calendar" },
  { key: "related", label: "Related" },
];

export function BusinessDetailScreen({
  hubId,
  entryFrom = "drawer",
}: {
  readonly hubId: string;
  readonly entryFrom?: BusinessEntryFrom;
}) {
  const { offline } = useNetworkStatus();
  const [tab, setTab] = useState<BusinessTab>("overview");
  const query = useQuery({
    queryKey: queryKeys.businessHub(hubId),
    queryFn: () => fetchBusinessHub(hubId),
    staleTime: 60_000,
  });
  const showError = showQueryErrorBanner(offline, query.error);

  return (
    <ScreenChrome title="Business Hub" leading={businessChromeLeading(entryFrom)}>
      <View style={{ flex: 1 }}>
        {showError ? (
          <RetryBanner
            className="mx-5 mt-3"
            message={queryErrorMessage(query.error, "Could not load business hub.")}
            onPress={() => void query.refetch()}
          />
        ) : null}
        {!query.data && query.isLoading ? (
          <View className="flex-1 items-center justify-center">
            <Text variant="secondary">Loading business hub…</Text>
          </View>
        ) : query.data ? (
          <ScrollView className="flex-1 px-5 pt-2" contentContainerStyle={{ paddingBottom: 32 }}>
            <HorizontalPillSubnav tabs={TABS} value={tab} onChange={setTab} />
            <Text variant="title">{query.data.primary.name}</Text>
            <Text variant="secondary" className="mt-1">
              {query.data.primary.taxClass}
              {query.data.primary.formationState ? ` · ${query.data.primary.formationState}` : ""}
            </Text>

            {tab === "overview" ? (
              <>
                <View className="mt-5 rounded-2xl border border-border bg-card p-4">
                  <Text variant="detail" weight="medium">Upcoming responsibilities</Text>
                  {query.data.obligations.slice(0, 5).map((row) => (
                    <View key={row.id} className="mt-2 border-b border-border pb-2">
                      <Text variant="detail">{row.title}</Text>
                      <Text variant="secondary">{`${row.jurisdiction} · due ${row.dueDate} · ${row.status}`}</Text>
                    </View>
                  ))}
                </View>

                <View className="mt-4 rounded-2xl border border-border bg-card p-4">
                  <Text variant="detail" weight="medium">Setup checklist</Text>
                  {query.data.setupItems.slice(0, 10).map((row) => (
                    <View key={row.id} className="mt-2 border-b border-border pb-2">
                      <Text variant="detail">{row.title}</Text>
                      <Text variant="secondary">{`${row.category} · ${row.status}`}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            {tab === "calendar" ? (
              <View className="mt-4 rounded-2xl border border-border bg-card p-4">
                <Text variant="detail" weight="medium">All obligations</Text>
                {query.data.obligations.map((row) => (
                  <View key={row.id} className="mt-2 border-b border-border pb-2">
                    <Text variant="detail">{row.title}</Text>
                    <Text variant="secondary">{`${row.jurisdiction} · due ${row.dueDate} · ${row.status}`}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {tab === "related" ? (
              <View className="mt-4 rounded-2xl border border-border bg-card p-4">
                <Text variant="detail" weight="medium">Related entities</Text>
                {query.data.members.map((row) => (
                  <View key={row.id} className="mt-2 border-b border-border pb-2">
                    <Text variant="detail">{row.name}</Text>
                    <Text variant="secondary">
                      {row.taxClass}
                      {row.formationState ? ` · ${row.formationState}` : ""}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
        ) : null}
      </View>
    </ScreenChrome>
  );
}
