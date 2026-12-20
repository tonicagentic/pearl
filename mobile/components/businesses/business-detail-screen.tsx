import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";

import { AddComposer } from "@/components/ui/add-composer";
import { Button } from "@/components/ui/button";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";
import { deleteBusinessHubResource, fetchBusinessHub, patchBusinessHub } from "@/src/businesses-client";
import { businessChromeLeading, type BusinessEntryFrom } from "@/src/overview-ui";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { useNetworkStatus } from "@/src/network-status";

type BusinessTab = "overview" | "calendar" | "related" | "contractors";

const TABS: readonly PillSubnavTab<BusinessTab>[] = [
  { key: "overview", label: "Overview" },
  { key: "calendar", label: "Calendar" },
  { key: "related", label: "Related" },
  { key: "contractors", label: "Contractors" },
];

export function BusinessDetailScreen({
  hubId,
  entryFrom = "drawer",
}: {
  readonly hubId: string;
  readonly entryFrom?: BusinessEntryFrom;
}) {
  const { offline } = useNetworkStatus();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<BusinessTab>("overview");
  const [composerOpen, setComposerOpen] = useState(false);
  const [newContractorName, setNewContractorName] = useState("");
  const [busy, setBusy] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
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

            {tab === "contractors" ? (
              <View className="mt-4 gap-3">
                <View className="rounded-2xl border border-border bg-card p-4">
                  <Text variant="detail" weight="medium">1099 readiness</Text>
                  <Text variant="secondary" className="mt-1">
                    Tax year {query.data.contractorReadiness.taxYear} · ${query.data.contractorReadiness.threshold} threshold
                  </Text>
                  <Text variant="secondary" className="mt-2">
                    Ready {query.data.contractorReadiness.counts.ready} · Missing W-9 {query.data.contractorReadiness.counts.missing_w9} · Missing TIN {query.data.contractorReadiness.counts.missing_tin}
                  </Text>
                </View>
                <Button
                  label="Add contractor"
                  onPress={() => {
                    setComposerError(null);
                    setComposerOpen(true);
                  }}
                />
                <View className="rounded-2xl border border-border bg-card p-4">
                  <Text variant="detail" weight="medium">Contractors</Text>
                  {query.data.payees.length === 0 ? (
                    <Text variant="secondary" className="mt-2">No contractors yet.</Text>
                  ) : query.data.payees.map((row) => (
                    <View key={row.id} className="mt-2 border-b border-border pb-2">
                      <Text variant="detail">{row.displayName}</Text>
                      <Text variant="secondary">{`${row.w9Status.replaceAll("_", " ")} · ${row.readinessStatus.replaceAll("_", " ")} · $${row.ytdPaid.toFixed(2)} YTD`}</Text>
                      <View className="mt-2 flex-row gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          label={row.w9Status === "received" ? "Mark missing" : "Mark received"}
                          onPress={() => {
                            setBusy(true);
                            setComposerError(null);
                            void patchBusinessHub(hubId, {
                              resource: "payee",
                              payload: {
                                id: row.id,
                                displayName: row.displayName,
                                kind: row.kind,
                                contactId: row.contactId,
                                tinLast4: row.tinLast4,
                                w9Status: row.w9Status === "received" ? "missing" : "received",
                                onboardingStatus: row.onboardingStatus,
                                is1099Eligible: row.is1099Eligible,
                              },
                            }).then((next) => {
                              queryClient.setQueryData(queryKeys.businessHub(hubId), next);
                            }).catch((cause) => {
                              setComposerError(cause instanceof Error ? cause.message : "Could not save contractor.");
                            }).finally(() => {
                              setBusy(false);
                            });
                          }}
                          disabled={busy}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          label="Remove"
                          onPress={() => {
                            setBusy(true);
                            setComposerError(null);
                            void deleteBusinessHubResource(hubId, "payee", row.id).then((next) => {
                              queryClient.setQueryData(queryKeys.businessHub(hubId), next);
                            }).catch((cause) => {
                              setComposerError(cause instanceof Error ? cause.message : "Could not remove contractor.");
                            }).finally(() => {
                              setBusy(false);
                            });
                          }}
                          disabled={busy}
                        />
                      </View>
                    </View>
                  ))}
                </View>
                {composerError ? (
                  <Text tone="destructive" variant="secondary">{composerError}</Text>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        ) : null}
      </View>
      <AddComposer
        open={composerOpen}
        onClose={() => {
          setComposerOpen(false);
          setNewContractorName("");
          setComposerError(null);
        }}
        onSubmit={() => {
          const name = newContractorName.trim();
          if (!name) return;
          setBusy(true);
          setComposerError(null);
          void patchBusinessHub(hubId, {
            resource: "payee",
            payload: {
              displayName: name,
              kind: "contractor",
              w9Status: "missing",
              onboardingStatus: "onboarding",
              is1099Eligible: true,
            },
          }).then((next) => {
            queryClient.setQueryData(queryKeys.businessHub(hubId), next);
            setComposerOpen(false);
            setNewContractorName("");
          }).catch((cause) => {
            setComposerError(cause instanceof Error ? cause.message : "Could not add contractor.");
          }).finally(() => {
            setBusy(false);
          });
        }}
        canSubmit={newContractorName.trim().length > 0 && !busy}
        busy={busy}
        sheetTitle="New contractor"
        submitLabel="Add contractor"
        title={newContractorName}
        onChangeTitle={setNewContractorName}
        titlePlaceholder="Contractor name"
        titleAccessibilityLabel="Contractor name"
        error={composerError}
      />
    </ScreenChrome>
  );
}
