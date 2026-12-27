import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { LandmarkIcon, PlusIcon, WalletIcon } from "@/components/ui/icons";

import { BankChangeReview } from "./bank-change-review";
import { FinanceTargetPicker } from "./finance-target-picker";
import { FinanceButton as Button, Disclosure, FinanceCard, FinanceDivider, FinanceIcon, FinanceRow, FinanceSection, humanize } from "./finance-ui";
import { Text } from "@/components/ui/text";
import { authedJson } from "@/src/http";
import { useAuth } from "@/src/auth";
import {
  createFinanceEntity,
  createPlaidLinkToken,
  exchangePlaidToken,
  fetchFinanceAccounts,
  fetchFinanceEntities,
  type BankFeed,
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

const CONNECTIONS_STALE_MS = 30_000;

function needsAttention(feed: BankFeed) {
  const action = plaidRecoveryAction(feed);
  return action === "Reconnect" || action === "Retry sync" || Boolean(feed.newAccountsAvailable);
}

export function FinancesConnectionsPanel({
  onOpenAccounts,
  onLinked,
  hideHeader = false,
}: {
  readonly onOpenAccounts?: () => void;
  /** Advance onboarding after a successful link or retry. */
  readonly onLinked?: () => void;
  readonly hideHeader?: boolean;
} = {}) {
  const { offline } = useNetworkStatus();
  const { viewerName } = useAuth();
  const queryClient = useQueryClient();
  const [entityId, setEntityId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; message: string } | null>(null);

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

  const onSync = async (id: string, allowRefresh: boolean) => {
    setError(null);
    setNotice(null);
    setBusy(`sync:${id}`);
    try {
      const result: {
        ok?: boolean;
        feeds?: { id: string; status: string }[];
        refreshSkipped?: string | null;
      } = await syncFinancePlaidItem(id, allowRefresh);
      const issue = result.feeds && plaidLinkIssue({ itemId: id, feeds: result.feeds });
      if (issue || result.ok === false) {
        setError(issue || "Bank sync failed. Retry sync below.");
      } else {
        if (result.refreshSkipped) {
          setNotice({ id, message: "Bank refresh unavailable. Pearl checked for existing updates." });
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
  const attentionFeeds = feeds.filter((feed) => needsAttention(feed) || feed.reviewCount);
  const otherFeeds = feeds.filter((feed) => !needsAttention(feed) && !feed.reviewCount);
  const archived = accountsQuery.data?.archivedAccounts ?? [];
  const bankChangeCount = feeds.reduce((total, feed) => total + (feed.reviewCount ?? 0), 0);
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
    <View className="gap-6 pb-4">
      {hideHeader ? null : (
        <Text variant="secondary" className="px-1">
          Banks connect securely through Plaid so Pearl can keep balances and transactions up to date.
        </Text>
      )}

      {showError ? (
        <FinanceCard className="items-start gap-2">
          <Text variant="secondary" tone="destructive">
            {error ??
              queryErrorMessage(
                accountsQuery.error || entitiesQuery.error,
                "Couldn’t load connections.",
              )}
          </Text>
          <Button label="Reload connections" variant="secondary" size="sm"
            disabled={offline || busy !== null || accountsFetching || entitiesFetching}
            onPress={() => {
              setError(null);
              void Promise.all([refetchAccounts(), refetchEntities()]);
            }} />
        </FinanceCard>
      ) : null}

      {accountsQuery.isPending && !accountsQuery.data ? <ActivityIndicator /> : null}
      {bankChangeCount > 0 ? (
        <FinanceSection title={`Bank changes to review (${bankChangeCount})`}>
          <BankChangeReview />
        </FinanceSection>
      ) : archived.length > 0 ? <BankChangeReview hideEmpty /> : null}
      {renderFeeds("Needs attention", attentionFeeds)}
      {renderFeeds(attentionFeeds.length ? "Other connections" : "Your connections", otherFeeds)}

      <View className="gap-3">
        {entities.length > 1 ? (
          <FinanceTargetPicker label="Owner for new accounts" allowEmpty={false} value={selectedEntity}
            onChange={setEntityId}
            options={entities.map(e => ({ id: e.id, name: e.name, groupName: humanize(e.taxClass) }))} />
        ) : null}
        {offline || (selectedEntityObj && entities.length < 2) ? (
          <Text variant="caption" className="px-1">
            {offline ? "Connect to the internet to manage banks." : `New accounts belong to ${selectedEntityObj?.name}.`}
          </Text>
        ) : null}
        {hideHeader && feeds.some(feed => ["Connected", "Waiting for bank", "Linked"].includes(bankProgress(feed))) && onLinked ? (
          <Button label="Continue with linked accounts" variant="secondary" onPress={onLinked} />
        ) : null}
        <Button label="Link bank" icon={PlusIcon} loading={busy === "link"}
          disabled={offline || busy !== null || entitiesQuery.isPending} onPress={() => void onLink()} />
        {sandbox ? (
          <Button label="Add sandbox bank" variant="secondary" loading={busy === "sandbox"}
            disabled={offline || busy !== null} onPress={() => void onSandbox()} />
        ) : null}
      </View>

      {onOpenAccounts && accounts.length > 0 ? (
        <FinanceCard flush>
          <FinanceRow title="View accounts" leading={<FinanceIcon icon={WalletIcon} />}
            subtitle={`${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`} onPress={onOpenAccounts} />
        </FinanceCard>
      ) : null}

      {archived.length > 0 && (
        <Disclosure label={`Archived accounts (${archived.length})`}>
          <Text variant="caption" className="px-1">
            History stays in reports. To reconnect, select all accounts from the original connection.
          </Text>
          {archived.map((a) => (
            <FinanceCard key={a.id} className="gap-2">
              <View>
                <Text variant="detail" weight="medium">{a.name}</Text>
                <Text variant="caption">{a.entityName}</Text>
              </View>
              <View className="flex-row flex-wrap gap-2">
                <Button label="Relink bank" size="sm" variant="secondary" disabled={offline || busy !== null}
                  onPress={() => void onLink(undefined, a)} />
                <Button label="Delete archive…" size="sm" variant="ghost" disabled={offline || busy !== null}
                  onPress={() => deleteArchive(a.id, `${a.name} · ${a.entityName}`)} />
              </View>
            </FinanceCard>
          ))}
        </Disclosure>
      )}
    </View>
  );

  function renderFeeds(title: string, rows: BankFeed[]) {
    if (!rows.length) return null;
    return (
      <FinanceSection title={title}>
        <FinanceCard flush>
          {rows.map((feed, index) => {
            const state = bankProgress(feed);
            const action = plaidRecoveryAction(feed);
            const editing = action === "Reconnect" ||
              (action !== "Retry sync" && state !== "Importing" && Boolean(feed.newAccountsAvailable));
            const label = editing && action !== "Reconnect" ? "Choose accounts" : action;
            return (
              <View key={feed.id}>
                {index > 0 ? <FinanceDivider /> : null}
                <View className="gap-3 p-4">
                  <View className="flex-row items-center gap-3">
                    <FinanceIcon icon={LandmarkIcon} tone={needsAttention(feed) ? "warning" : "muted"} />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="detail" weight="semibold" numberOfLines={1}>{feed.institutionName}</Text>
                      <Text variant="secondary" tone={needsAttention(feed) ? "default" : "muted"}>
                        {state} · {feed.accountCount} {feed.accountCount === 1 ? "account" : "accounts"}
                      </Text>
                    </View>
                    <Button size="sm"
                      label={busy === `sync:${feed.id}` ? "Checking…" : label}
                      accessibilityLabel={`${label} for ${feed.institutionName}`}
                      variant="secondary"
                      disabled={offline || busy !== null}
                      onPress={() => void (editing ? onLink(feed.id) : onSync(feed.id, action !== "Check status"))}
                    />
                  </View>
                  <View className="gap-0.5">
                    <Text variant="caption">Last checked by bank: {bankTimestamp(feed.lastSuccessfulUpdate)}</Text>
                    <Text variant="caption">
                      Last imported by Pearl: {feed.lastSyncedAt ? bankTimestamp(feed.lastSyncedAt) : "Not yet"}
                    </Text>
                    {feed.newAccountsAvailable ? <Text variant="caption" weight="medium" tone="default">New accounts available</Text> : null}
                    {feed.reviewCount ? (
                      <Text variant="caption" weight="medium" tone="default">
                        {feed.reviewCount} bank {feed.reviewCount === 1 ? "change" : "changes"} to review
                      </Text>
                    ) : null}
                    {notice?.id === feed.id ? (
                      <Text accessibilityLiveRegion="polite" variant="caption">{notice.message}</Text>
                    ) : null}
                  </View>
                  <Disclosure label={`Manage ${feed.institutionName}`}>
                    <View className="flex-row flex-wrap gap-2">
                      {action !== "Reconnect" && !editing ? (
                        <Button label="Manage accounts" size="sm" variant="secondary"
                          disabled={offline || busy !== null || state === "Importing"}
                          onPress={() => void onLink(feed.id)} />
                      ) : null}
                      <Button label={busy === `remove:${feed.id}` ? "Disconnecting…" : "Disconnect…"}
                        accessibilityLabel={`Disconnect ${feed.institutionName}`}
                        size="sm" variant="ghost"
                        disabled={offline || busy !== null || !accountsQuery.data?.archivedAccounts}
                        onPress={() => disconnect(feed)} />
                    </View>
                  </Disclosure>
                </View>
              </View>
            );
          })}
        </FinanceCard>
      </FinanceSection>
    );
  }

  function disconnect(feed: BankFeed) {
    Alert.alert(
      `Disconnect ${feed.institutionName}?`,
      "Stop syncing and archive these accounts. Past transactions and reports will stay available.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Disconnect", style: "destructive", onPress: () => {
          setError(null);
          setBusy(`remove:${feed.id}`);
          void removeFinancePlaidItem(feed.id)
            .then(async (result) => {
              await reload();
              if (result.revoked === false) {
                Alert.alert("Accounts archived", "Pearl stopped syncing. We couldn’t confirm revocation at your bank. Check connected apps at your bank.");
              }
            })
            .catch((err) => setError(err instanceof Error ? err.message : "Disconnect failed."))
            .finally(() => setBusy(null));
        } },
      ],
    );
  }
}
