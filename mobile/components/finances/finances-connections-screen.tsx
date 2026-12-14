import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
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
  /** Fired after a successful new bank link (not reconnect/remove). */
  readonly onLinked?: () => void;
  readonly hideHeader?: boolean;
} = {}) {
  const { offline } = useNetworkStatus();
  const { viewerName } = useAuth();
  const queryClient = useQueryClient();
  const [entityId, setEntityId] = useState("");
  const [entityPickerOpen, setEntityPickerOpen] = useState(false);
  const [sandbox, setSandbox] = useState(false);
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
      void createPlaidLinkToken()
        .then((token) => {
          setSandbox(Boolean(token.sandbox) || token.env === "sandbox");
        })
        .catch(() => undefined);
    }, [refetchAccounts, refetchEntities]),
  );

  const entities = entitiesQuery.data?.entities ?? [];
  const selectedEntity =
    entityId ||
    entitiesQuery.data?.youId ||
    entities.find((e) => e.taxClass === "individual")?.id ||
    entities[0]?.id ||
    "";
  const selectedEntityObj = entities.find((e) => e.id === selectedEntity);

  const reload = async () => {
    await Promise.all([
      accountsQuery.refetch(),
      entitiesQuery.refetch(),
      queryClient.invalidateQueries({ queryKey: ["finances"] }),
    ]);
  };

  // Silently ensure an individual tax entity exists when linking a bank so
  // entity setup never blocks adding personal accounts.
  const ensureEntityId = async (): Promise<string> => {
    if (selectedEntity) return selectedEntity;
    const fetched = await entitiesQuery.refetch();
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
      await sandboxLinkFinanceBank(targetEntityId);
      await reload();
      onLinked?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sandbox link failed.");
    } finally {
      setBusy(null);
    }
  };

  const onLink = async (plaidItemId?: string) => {
    setBusy("link");
    setError(null);
    try {
      const targetEntityId = plaidItemId ? "" : await ensureEntityId();
      const token = await createPlaidLinkToken(plaidItemId);
      setSandbox(Boolean(token.sandbox) || token.env === "sandbox");
      if (!token.linkToken) {
        throw new Error(token.error ?? "Could not start Plaid Link.");
      }
      await openPlaidLink({
        linkToken: token.linkToken,
        onSuccess: (publicToken, institutionName) => {
          void (async () => {
            try {
              if (plaidItemId) {
                await exchangePlaidToken({ plaidItemId });
                await reload();
              } else {
                await exchangePlaidToken({
                  publicToken,
                  entityId: targetEntityId,
                  institutionName,
                });
                await reload();
                onLinked?.();
              }
            } catch (err) {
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

  const feeds = accountsQuery.data?.feeds ?? [];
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
        </View>
      ) : null}

      {/* Primary connect actions */}
      <View className="gap-2.5">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Link bank"
          disabled={busy !== null}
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
            disabled={busy !== null}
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
              const needsLogin = feed.status === "login_required";
              const statusLabel = needsLogin ? "Needs reconnect" : "Active";

              return (
                <View key={feed.id}>
                  {index > 0 ? (
                    <View
                      className="bg-border/60 mx-4"
                      style={{ height: StyleSheet.hairlineWidth }}
                    />
                  ) : null}
                  <View className="flex-row items-center justify-between gap-3 px-4 py-3.5">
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
                              needsLogin ? "bg-amber-500" : "bg-emerald-500"
                            }`}
                          />
                          <Text
                            variant="caption"
                            tone="muted"
                            numberOfLines={1}
                          >
                            {feed.accountCount}{" "}
                            {feed.accountCount === 1 ? "account" : "accounts"} ·{" "}
                            {statusLabel}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View className="flex-row items-center gap-1.5">
                      {needsLogin ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Reconnect"
                          disabled={busy !== null}
                          onPress={() => void onLink(feed.id)}
                          className="rounded-full bg-amber-500/15 px-3 py-1.5 active:opacity-75"
                        >
                          <Text
                            variant="caption"
                            weight="semibold"
                            className="text-amber-700 dark:text-amber-300"
                          >
                            Reconnect
                          </Text>
                        </Pressable>
                      ) : null}

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Sync"
                        disabled={busy !== null}
                        onPress={() => {
                          setBusy(`sync:${feed.id}`);
                          void syncFinancePlaidItem(feed.id)
                            .then(reload)
                            .catch((err) =>
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : "Sync failed.",
                              ),
                            )
                            .finally(() => setBusy(null));
                        }}
                        hitSlop={4}
                        className="bg-muted size-9 items-center justify-center rounded-full active:opacity-70"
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
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Remove"
                        disabled={busy !== null}
                        onPress={() => {
                          Alert.alert(
                            "Remove bank?",
                            "This deletes the connection and imported transactions.",
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Remove",
                                style: "destructive",
                                onPress: () => {
                                  setBusy(`remove:${feed.id}`);
                                  void removeFinancePlaidItem(feed.id)
                                    .then(reload)
                                    .catch((err) =>
                                      setError(
                                        err instanceof Error
                                          ? err.message
                                          : "Remove failed.",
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
                  disabled={!a.needsReconcile || !onReconcileAccount}
                  onPress={() =>
                    a.needsReconcile && onReconcileAccount
                      ? onReconcileAccount(a.id)
                      : undefined
                  }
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
                        ? ` · ${a.unclearedCount} uncleared`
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

      {/* Tax entity assignment: hidden unless user has multiple tax entities */}
      {entities.length > 1 ? (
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
      ) : null}
    </View>
  );
}
