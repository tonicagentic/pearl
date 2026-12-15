import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { useCSSVariable } from "uniwind";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { Text } from "@/components/ui/text";
import {
  createFinanceCategory,
  createFinanceCategoryGroup,
  fetchFinanceCategories,
  patchFinanceCategory,
  patchFinanceCategoryGroup,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

export function FinancesAccountsPanel({
  hideHeader = false,
  compact: _compact = false,
}: {
  readonly hideHeader?: boolean;
  /** Reserved for onboarding embed density; layout is already compact. */
  readonly compact?: boolean;
} = {}) {
  void _compact;
  const { offline } = useNetworkStatus();
  const [newGroupName, setNewGroupName] = useState("");
  const [newCategoryByGroup, setNewCategoryByGroup] = useState<
    Record<string, string>
  >({});
  const [renameDraft, setRenameDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const client = useQueryClient();
  const categoriesQuery = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories,
  });

  const categoriesStaleRef = useRef(false);
  const {
    isStale: categoriesStale,
    isFetching: categoriesFetching,
    refetch: refetchCategories,
  } = categoriesQuery;
  useEffect(() => {
    categoriesStaleRef.current = categoriesStale && !categoriesFetching;
  }, [categoriesStale, categoriesFetching]);

  useFocusEffect(
    useCallback(() => {
      if (!offline && categoriesStaleRef.current) {
        void refetchCategories();
      }
    }, [offline, refetchCategories]),
  );

  const groups = categoriesQuery.data?.groups ?? [];

  return (
    <View className="gap-0 pb-2">
        {hideHeader ? null : (
          <Text variant="body" tone="muted" className="mb-4">
            Groups and categories for spend.
          </Text>
        )}

        {(showQueryErrorBanner(offline, categoriesQuery.error) || error) && (
          <Text variant="body" className="mb-3 text-rose-600">
            {error ??
              queryErrorMessage(
                categoriesQuery.error,
                "Could not load categories.",
              )}
          </Text>
        )}

        <View className="mb-4 gap-2 rounded-2xl border border-border p-4">
          <Text variant="label">Add group</Text>
          <TextField
            accessibilityLabel="Group name"
            size="compact"
            value={newGroupName}
            onChangeText={setNewGroupName}
            placeholder="Group name"
          />
          <Button
            label="Add group"
            disabled={!categoriesQuery.data}
            loading={busy === "group"}
            onPress={() => {
              const name = newGroupName.trim();
              if (!name) return;
              setBusy("group");
              setError(null);
              void createFinanceCategoryGroup({ name })
                .then(() => {
                  setNewGroupName("");
                  return invalidateFinanceQueries(client);
                })
                .catch((err) =>
                  setError(
                    err instanceof Error ? err.message : "Could not create group.",
                  ),
                )
                .finally(() => setBusy(null));
            }}
          />
        </View>

        {categoriesQuery.isPending && !categoriesQuery.data ? (
          <ActivityIndicator color={mutedColor} />
        ) : groups.length === 0 ? (
          <Text variant="body" tone="muted">
            No groups yet.
          </Text>
        ) : (
          groups.map((group) => (
            <View
              key={group.id}
              className="mb-4 gap-2 rounded-2xl border border-border p-4"
            >
              <TextField
            size="compact"
                value={renameDraft[`g:${group.id}`] ?? group.name}
                onChangeText={(text) =>
                  setRenameDraft((d) => ({ ...d, [`g:${group.id}`]: text }))
                }
              />
              {(renameDraft[`g:${group.id}`] ?? group.name) !== group.name ? (
                <Pressable
                  onPress={() => {
                    const name = (renameDraft[`g:${group.id}`] ?? "").trim();
                    if (!name) return;
                    setBusy(`g:${group.id}`);
                    void patchFinanceCategoryGroup(group.id, { name })
                      .then(() => {
                        setRenameDraft((d) => {
                          const next = { ...d };
                          delete next[`g:${group.id}`];
                          return next;
                        });
                        return invalidateFinanceQueries(client);
                      })
                      .catch((err) =>
                        setError(
                          err instanceof Error
                            ? err.message
                            : "Could not rename group.",
                        ),
                      )
                      .finally(() => setBusy(null));
                  }}
                >
                  <Text variant="caption" weight="medium">
                    Save group name
                  </Text>
                </Pressable>
              ) : null}
              {group.categories.map((cat) => (
                <View
                  key={cat.id}
                  className="gap-2 border-t border-border pt-2"
                >
                  <TextField
            size="compact"
                    value={renameDraft[`c:${cat.id}`] ?? cat.name}
                    onChangeText={(text) =>
                      setRenameDraft((d) => ({
                        ...d,
                        [`c:${cat.id}`]: text,
                      }))
                    }
                  />
                  <Text variant="caption" tone="muted">
                    {cat.monthActualLabel}
                  </Text>
                  <View className="flex-row gap-4">
                    {(renameDraft[`c:${cat.id}`] ?? cat.name) !== cat.name ? (
                      <Pressable
                        onPress={() => {
                          const name = (
                            renameDraft[`c:${cat.id}`] ?? ""
                          ).trim();
                          if (!name) return;
                          setBusy(`c:${cat.id}`);
                          void patchFinanceCategory(cat.id, { name })
                            .then(() => {
                              setRenameDraft((d) => {
                                const next = { ...d };
                                delete next[`c:${cat.id}`];
                                return next;
                              });
                              return invalidateFinanceQueries(client);
                            })
                            .catch((err) =>
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : "Could not rename category.",
                              ),
                            )
                            .finally(() => setBusy(null));
                        }}
                      >
                        <Text variant="caption" weight="medium">
                          Save
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => {
                        setBusy(`c:${cat.id}`);
                        void patchFinanceCategory(cat.id, { isArchived: true })
                          .then(() => invalidateFinanceQueries(client))
                          .catch((err) =>
                            setError(
                              err instanceof Error
                                ? err.message
                                : "Could not archive.",
                            ),
                          )
                          .finally(() => setBusy(null));
                      }}
                    >
                      <Text variant="caption" tone="muted">
                        Archive
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}
              <TextField
            size="compact"
                value={newCategoryByGroup[group.id] ?? ""}
                onChangeText={(text) =>
                  setNewCategoryByGroup((d) => ({ ...d, [group.id]: text }))
                }
                placeholder="New category"
              />
              <Button
                label="Add category"
                variant="secondary"
                loading={busy === `add:${group.id}`}
                onPress={() => {
                  const name = (newCategoryByGroup[group.id] ?? "").trim();
                  if (!name) return;
                  setBusy(`add:${group.id}`);
                  void createFinanceCategory({ name, groupId: group.id })
                    .then(() => {
                      setNewCategoryByGroup((d) => ({ ...d, [group.id]: "" }));
                      return invalidateFinanceQueries(client);
                    })
                    .catch((err) =>
                      setError(
                        err instanceof Error
                          ? err.message
                          : "Could not create category.",
                      ),
                    )
                    .finally(() => setBusy(null));
                }}
              />
            </View>
          ))
        )}
    </View>
  );
}
