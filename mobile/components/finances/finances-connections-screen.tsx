import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LandmarkIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { BankChangeReview } from "./bank-change-review";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { authedJson } from "@/src/http";
import { useAuth } from "@/src/auth";
import {
  createFinanceEntity,
  createPlaidLinkToken,
  exchangePlaidToken,
  fetchFinanceAccounts,
  fetchFinanceEntities,
  removeFinancePlaidItem,
  sandboxLinkFinanceBank,
  syncFinancePlaidItem,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { plaidLinkIssue, plaidRecoveryAction } from "@/lib/finance/plaid-freshness";
import { bankProgress, bankTimestamp } from "@/src/bank-progress";
import { useBankProgress } from "@/src/use-bank-progress";
import { openPlaidLink } from "@/src/plaid-link";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

const CONNECTIONS_STALE_MS = 5 * 60_000;

export function FinancesConnectionsPanel({
  onReconcileAccount,
  onLinked,
  hideHeader = false,
}: {
  readonly onReconcileAccount?: (accountId: string) => void;
  /** Advance onboarding after a successful link or retry. */
  readonly onLinked?: () => void;
  readonly hideHeader?: boolean;
} = {}) {
  const { offline } = useNetworkStatus();
  const { viewerName } = useAuth();
  const queryClient = useQueryClient();
  const [entityId, setEntityId] = useState("");
  const [entityPickerOpen, setEntityPickerOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: CONNECTIONS_STALE_MS,
  });
  const entitiesQuery = useQuery({
    queryKey: queryKeys.financesEntities,
    queryFn: fetchFinanceEntities,
    staleTime: CONNECTIONS_STALE_MS,
  });

  const staleRef = useRef({ accounts: false, entities: false });
  const {
    isStale: accountsStale,
    isFetching: accountsFetching,
    refetch: refetchAccounts,
  } = accountsQuery;
  const {
    isStale: entitiesStale,
    isFetching: entitiesFetching,
    refetch: refetchEntities,
  } = entitiesQuery;
  useEffect(() => {
    staleRef.current = {
      accounts: accountsStale && !accountsFetching,
      entities: entitiesStale && !entitiesFetching,
    };
  }, [accountsStale, accountsFetching, entitiesStale, entitiesFetching]);

  useFocusEffect(
    useCallback(() => {
      if (staleRef.current.accounts) {
        void refetchAccounts();
      }
      if (staleRef.current.entities) {
        void refetchEntities();
      }
    }, [refetchAccounts, refetchEntities]),
  );

  const sandbox = accountsQuery.data?.sandbox === true;
  const entities = entitiesQuery.data?.entities ?? [];
  const selectedEntity =
    entities.find(entity => entity.id === entityId)?.id ||
    entitiesQuery.data?.youId ||
    entities.find((e) => e.taxClass === "individual")?.id ||
    entities[0]?.id ||
    "";
  const selectedEntityObj = entities.find((e) => e.id === selectedEntity);

  const reload = async () => {
    await invalidateFinanceQueries(queryClient);
  };

  // Silently ensure an individual tax entity exists when linking a bank so
  // entity setup never blocks adding personal accounts.
  const ensureEntityId = async (): Promise<string> => {
    if (selectedEntity) return selectedEntity;
    const fetched = await entitiesQuery.refetch();
    if (fetched.isError) throw new Error("Couldn’t verify your account owner. Try again.");
    const existing =
      fetched.data?.youId ||
      fetched.data?.entities.find((e) => e.taxClass === "individual")?.id ||
      fetched.data?.entities[0]?.id;
    if (existing) return existing;
    const created = await createFinanceEntity({
      name: viewerName?.trim() || "Personal",
      taxClass: "individual",
    });
    setEntityId(created.createdId);
    void entitiesQuery.refetch();
    return created.createdId;
  };

  const onSandbox = async () => {
    setBusy("sandbox");
    setError(null);
    try {
      const targetEntityId = await ensureEntityId();
      const result = await sandboxLinkFinanceBank(targetEntityId);
      await reload();
      const issue = plaidLinkIssue(result);
      if (issue) setError(issue);
      else onLinked?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sandbox link failed.");
    } finally {
      setBusy(null);
    }
  };

  const onLink = async (plaidItemId?: string, archive?: { id: string; entityId: string }) => {
    setBusy("link");
    setError(null);
    try {
      const targetEntityId = plaidItemId ? "" : archive?.entityId ?? await ensureEntityId();
      const token = await createPlaidLinkToken(plaidItemId);
      if (!token.linkToken) {
        throw new Error(token.error ?? "Could not start Plaid Link.");
      }
      await openPlaidLink({
        linkToken: token.linkToken,
        onSuccess: (publicToken, institutionName) => {
          void (async () => {
            try {
              const result = await exchangePlaidToken(plaidItemId
                ? { plaidItemId }
                : { publicToken, entityId: targetEntityId, institutionName, relinkAccountId: archive?.id });
              await reload();
              const issue = plaidLinkIssue(result);
              if (issue) setError(issue);
              else onLinked?.();
            } catch (err) {
              void reload();
              setError(
                err instanceof Error ? err.message : "Could not link bank.",
              );
            } finally {
              setBusy(null);
            }
          })();
        },
        onExit: () => setBusy(null),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start Link.");
      setBusy(null);
    }
  };

  const onSync = async (id: string) => {
    setError(null);
    setBusy(`sync:${id}`);
    try {
      const result: {
        ok?: boolean;
        feeds?: { id: string; status: string }[];
        refreshSkipped?: string | null;
      } = await syncFinancePlaidItem(id);
      const issue = result.feeds && plaidLinkIssue({ itemId: id, feeds: result.feeds });
      if (issue || result.ok === false) {
        setError(issue || "Bank sync failed. Retry sync below.");
      } else {
        if (result.refreshSkipped) {
          Alert.alert("Bank refresh unavailable", "Pearl checked the data already available.");
        }
        onLinked?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bank sync failed. Retry sync below.");
    } finally {
      // Even a failed request can move the bank to reconnect-required.
      await reload().catch(() => setError("Could not reload bank status."));
      setBusy(null);
    }
  };

  const feeds = accountsQuery.data?.feeds ?? [];
  const archived = accountsQuery.data?.archivedAccounts ?? [];
  const deleteArchive = (id: string, name: string) => {
    Alert.alert(`Delete ${name} permanently?`,
      "All transactions in this archive will be lost and past reports will change. This cannot be undone.",
      [
        { text: "Keep archive", style: "cancel" },
        { text: "Delete forever", style: "destructive", onPress: async () => {
          setBusy(`delete:${id}`);
          setError(null);
          try {
            await authedJson(`/api/v1/plaid/accounts/${encodeURIComponent(id)}/permanent`, {
              method: "DELETE", json: { confirm: "DELETE" },
            });
            await reload();
          } catch (err) {
            Alert.alert("Could not delete archive", err instanceof Error ? err.message : "Try again.");
          } finally {
            setBusy(null);
          }
        } },
      ]);
  };
  useBankProgress(feeds, offline);
  const accounts = accountsQuery.data?.accounts ?? [];
  const showError =
    showQueryErrorBanner(offline, accountsQuery.error || entitiesQuery.error) ||
    error;

  return (
    <View className="gap-5 pb-4">
      {hideHeader ? null : (
        <Text variant="secondary" tone="muted" className="px-1 text-[14px]">
          Securely connect banks and cards through Plaid to sync balances and
          transactions.
        </Text>
      )}

      {showError ? (
        <View className="rounded-2xl bg-rose-500/10 px-4 py-3">
          <Text variant="secondary" className="text-rose-600 dark:text-rose-400">
            {error ??
              queryErrorMessage(
                accountsQuery.error || entitiesQuery.error,
                "Could not load connections.",
              )}
          </Text>
          <Button label="Reload connections" variant="ghost" size="sm"
            disabled={offline || busy !== null || accountsFetching || entitiesFetching}
            onPress={() => {
              setError(null);
              void Promise.all([refetchAccounts(), refetchEntities()]);
            }} />
        </View>
      ) : null}

      {/* Primary connect actions */}
      <View className="gap-2.5">
        {entities.length > 1 ? entityPicker() : null}
        {offline || (selectedEntityObj && entities.length < 2) ? (
          <Text variant="caption" tone="muted">
            {offline ? "Connect to the internet to manage banks." : `New accounts belong to ${selectedEntityObj?.name}.`}
          </Text>
        ) : null}
        {hideHeader && feeds.some(feed => ["Connected", "Waiting for bank", "Linked"].includes(bankProgress(feed))) && onLinked ? (
          <Pressable accessibilityRole="button" onPress={onLinked} className="py-3">
            <Text variant="body" weight="medium">Continue with linked accounts</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Link bank"
          disabled={offline || busy !== null || entitiesQuery.isPending}
          onPress={() => void onLink()}
          className="bg-foreground flex-row items-center justify-center gap-2 rounded-full py-3.5 active:opacity-80"
          style={{ opacity: busy !== null && busy !== "link" ? 0.5 : 1 }}
        >
          {busy === "link" ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <Icon as={PlusIcon} className="text-background size-4" />
          )}
          <Text
            variant="label"
            weight="semibold"
            className="text-background text-[15px]"
          >
            Link bank
          </Text>
        </Pressable>

        {sandbox ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add sandbox bank"
            disabled={offline || busy !== null}
            onPress={() => void onSandbox()}
            className="border-border/60 bg-card flex-row items-center justify-center gap-2 rounded-full border py-3 active:opacity-75"
            style={{ opacity: busy !== null && busy !== "sandbox" ? 0.5 : 1 }}
          >
            {busy === "sandbox" ? (
              <ActivityIndicator size="small" color={mutedColor} />
            ) : null}
            <Text variant="secondary" weight="medium" tone="default">
              Add sandbox bank
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Connected banks */}
      {feeds.length > 0 ? (
        <View className="gap-2">
          <Text variant="secondary" weight="semibold" tone="muted" className="px-1">
            Connected banks
          </Text>
          <View className="border-border/50 bg-card overflow-hidden rounded-[20px] border">
            {feeds.map((feed, index) => {
              const syncing = busy === `sync:${feed.id}`;
              const removing = busy === `remove:${feed.id}`;
              const statusLabel = bankProgress(feed);
              const action = plaidRecoveryAction(feed);
              const needsLogin = action === "Reconnect";

              return (
                <View key={feed.id}>
                  {index > 0 ? (
                    <View
                      className="bg-border/60 mx-4"
                      style={{ height: StyleSheet.hairlineWidth }}
                    />
                  ) : null}
                  <View className="gap-3 px-4 py-3.5">
                    <View className="min-w-0 flex-1 flex-row items-center gap-3">
                      <View className="bg-muted size-9 shrink-0 items-center justify-center rounded-full">
                        <Icon
                          as={LandmarkIcon}
                          className="text-foreground size-4"
                        />
                      </View>
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text
                          variant="body"
                          weight="semibold"
                          numberOfLines={1}
                          className="text-[15px] leading-[20px]"
                        >
                          {feed.institutionName}
                        </Text>
                        <View className="flex-row items-center gap-1.5">
                          <View
                            className={`size-1.5 rounded-full ${
                              statusLabel === "Connected" ? "bg-emerald-500" : "bg-amber-500"
                            }`}
                          />
                          <Text
                            variant="caption"
                            tone="muted"
                          >
                            {feed.accountCount}{" "}
                            {feed.accountCount === 1 ? "account" : "accounts"} ·{" "}
                            {statusLabel}
                          </Text>
                        </View>
                        <Text variant="caption" tone="muted">
                          Bank check: {bankTimestamp(feed.lastSuccessfulUpdate)}
                        </Text>
                        <Text variant="caption" tone="muted">
                          Imported: {feed.lastSyncedAt ? bankTimestamp(feed.lastSyncedAt) : "Not yet"}
                        </Text>
                        {feed.reviewCount ? <Text variant="caption" weight="medium">
                          {feed.reviewCount} bank {feed.reviewCount === 1 ? "change" : "changes"} to review
                        </Text> : null}
                        {feed.newAccountsAvailable && <Text variant="caption" weight="medium">New accounts available</Text>}
                      </View>
                    </View>

                    <View className="flex-row flex-wrap items-center gap-2">
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={needsLogin ? "Reconnect" : "Manage bank accounts"}
                          disabled={offline || busy !== null || statusLabel === "Importing"}
                          onPress={() => void onLink(feed.id)}
                          className="rounded-full bg-muted px-3 py-2.5 active:opacity-75"
                        >
                          <Text
                            variant="caption"
                            weight="semibold"
                          >
                            {needsLogin ? "Reconnect" : feed.newAccountsAvailable ? "Choose accounts" : "Manage accounts"}
                          </Text>
                        </Pressable>

                      {!needsLogin && <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Retry update for ${feed.institutionName}`}
                        disabled={offline || busy !== null}
                        onPress={() => void onSync(feed.id)}
                        hitSlop={4}
                        className="bg-muted flex-row gap-1.5 px-3 py-2.5 items-center justify-center rounded-full active:opacity-70"
                        style={{ opacity: busy !== null && !syncing ? 0.5 : 1 }}
                      >
                        {syncing ? (
                          <ActivityIndicator size="small" color={mutedColor} />
                        ) : (
                          <Icon
                            as={RefreshCwIcon}
                            className="text-foreground size-4"
                          />
                        )}
                        <Text variant="caption" weight="semibold">{syncing ? "Syncing…" : action}</Text>
                      </Pressable>}

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Disconnect ${feed.institutionName}`}
                        disabled={offline || busy !== null || !accountsQuery.data?.archivedAccounts}
                        onPress={() => {
                          Alert.alert(
                            `Disconnect ${feed.institutionName}?`,
                            "Stop syncing and archive these accounts. Past transactions and reports will stay available.",
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Disconnect",
                                style: "destructive",
                                onPress: () => {
                                  setBusy(`remove:${feed.id}`);
                                  void removeFinancePlaidItem(feed.id)
                                    .then(async result => {
                                      await reload();
                                      if (result.revoked === false) {
                                        Alert.alert("Accounts archived", "Pearl stopped syncing. We couldn’t confirm revocation at your bank. Check connected apps at your bank.");
                                      }
                                    })
                                    .catch((err) =>
                                      setError(
                                        err instanceof Error
                                          ? err.message
                                          : "Disconnect failed.",
                                      ),
                                    )
                                    .finally(() => setBusy(null));
                                },
                              },
                            ],
                          );
                        }}
                        hitSlop={4}
                        className="bg-muted size-9 items-center justify-center rounded-full active:opacity-70"
                        style={{
                          opacity: busy !== null && !removing ? 0.5 : 1,
                        }}
                      >
                        {removing ? (
                          <ActivityIndicator size="small" color={mutedColor} />
                        ) : (
                          <Icon
                            as={Trash2Icon}
                            className="text-muted-foreground size-4"
                          />
                        )}
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {(archived.length > 0 || feeds.some(feed => feed.reviewCount)) && <BankChangeReview />}
      {/* Accounts list */}
      <View className="gap-2">
        <View className="flex-row items-baseline justify-between px-1">
          <Text variant="secondary" weight="semibold" tone="muted">
            Accounts
          </Text>
          {accounts.length > 0 ? (
            <Text variant="caption" tone="muted">
              {accounts.length}
            </Text>
          ) : null}
        </View>

        <View className="border-border/50 bg-card overflow-hidden rounded-[20px] border">
          {accountsQuery.isPending && !accountsQuery.data ? (
            <View className="items-center py-6">
              <ActivityIndicator color={mutedColor} />
            </View>
          ) : accounts.length === 0 ? (
            <View className="px-4 py-5">
              <Text variant="secondary" tone="muted">
                No accounts connected yet.
              </Text>
            </View>
          ) : (
            accounts.map((a, index) => (
              <View key={a.id}>
                {index > 0 ? (
                  <View
                    className="bg-border/60 mx-4"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                ) : null}
                <Pressable
                  disabled={!onReconcileAccount}
                  onPress={() => onReconcileAccount?.(a.id)}
                  className="flex-row items-center justify-between gap-3 px-4 py-3 active:bg-muted/50"
                >
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text
                      variant="body"
                      weight="medium"
                      numberOfLines={1}
                      className="text-[15px] leading-[20px]"
                    >
                      {a.name}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {a.institutionName ?? a.sourceLabel}
                      {a.needsReconcile
                        ? ` · ${a.unclearedCount} to review`
                        : ""}
                    </Text>
                  </View>
                  <Text
                    variant="body"
                    weight="semibold"
                    className="shrink-0 text-[15px]"
                  >
                    {a.balanceLabel}
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>
      </View>

      {archived.length > 0 && (
        <View className="gap-3">
          <Text variant="secondary" tone="muted" weight="semibold">Archived accounts</Text>
          <Text variant="caption" tone="muted">History stays in reports. To reconnect, select all accounts from the original connection.</Text>
          {archived.map(a => (
            <View key={a.id} className="rounded-2xl border border-border p-4 gap-2">
              <Text weight="medium">{a.name} · {a.entityName}</Text>
              <View className="flex-row gap-2 flex-wrap">
                <Button label="Relink bank" size="sm" variant="secondary" disabled={offline || busy !== null}
                  onPress={() => void onLink(undefined, a)} />
                <Button label="Delete archive…" size="sm" variant="ghost" disabled={offline || busy !== null}
                  onPress={() => deleteArchive(a.id, `${a.name} · ${a.entityName}`)} />
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );

  function entityPicker() {
    return (
        <View className="gap-2">
          <Text
            variant="secondary"
            weight="semibold"
            tone="muted"
            className="px-1"
          >
            Tax entity for new links
          </Text>
          <View className="border-border/50 bg-card overflow-hidden rounded-[20px] border">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose tax entity for new links"
              onPress={() => setEntityPickerOpen((open) => !open)}
              className="flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-muted/50"
            >
              <View className="min-w-0 flex-1">
                <Text variant="body" weight="medium" numberOfLines={1}>
                  {selectedEntityObj
                    ? `${selectedEntityObj.name} (${selectedEntityObj.taxClass})`
                    : "Default entity"}
                </Text>
              </View>
              <Icon
                as={entityPickerOpen ? ChevronUpIcon : ChevronDownIcon}
                className="text-muted-foreground size-4 shrink-0"
              />
            </Pressable>

            {entityPickerOpen
              ? entities.map((e) => {
                  const isSelected = selectedEntity === e.id;
                  return (
                    <View key={e.id}>
                      <View
                        className="bg-border/60 mx-4"
                        style={{ height: StyleSheet.hairlineWidth }}
                      />
                      <Pressable
                        onPress={() => {
                          setEntityId(e.id);
                          setEntityPickerOpen(false);
                        }}
                        className="flex-row items-center justify-between gap-3 px-4 py-3 active:bg-muted/50"
                      >
                        <Text
                          variant="secondary"
                          tone="default"
                          weight={isSelected ? "semibold" : "regular"}
                          numberOfLines={1}
                          className="flex-1"
                        >
                          {e.name} ({e.taxClass})
                        </Text>
                        {isSelected ? (
                          <Icon
                            as={CheckIcon}
                            className="text-primary size-4 shrink-0"
                          />
                        ) : null}
                      </Pressable>
                    </View>
                  );
                })
              : null}
          </View>
        </View>
    );
  }
}
