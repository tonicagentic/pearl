import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";

import { Icon } from "@/components/ui/icon";
import { ChevronDownIcon, ChevronUpIcon } from "@/components/ui/icons";
import { RetryBanner } from "@/components/ui/retry-banner";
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
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import {
  FinanceButton as Button, AmountRow, FinanceAddRow, FinanceCard, FinanceDivider, FinanceEmpty, FinanceRow, FinanceSheet, confirmAction, money,
} from "./finance-ui";

type Editor =
  | { kind: "new-group" }
  | { kind: "group"; id: string; name: string }
  | { kind: "new-category"; groupId: string; groupName: string }
  | { kind: "category"; id: string; name: string; groupName: string; actual: string };

const TITLES: Record<Editor["kind"], string> = {
  "new-group": "New group",
  group: "Edit group",
  "new-category": "New category",
  category: "Edit category",
};

export function FinancesAccountsPanel() {
  const { offline } = useNetworkStatus();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const client = useQueryClient();
  const categoriesQuery = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories,
  });

  const categoriesStaleRef = useRef(false);
  const { isStale: categoriesStale, isFetching: categoriesFetching, refetch: refetchCategories } = categoriesQuery;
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
  const open = (next: Editor) => {
    setError(null);
    setName("name" in next ? next.name : "");
    setEditor(next);
  };
  const run = async (save: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await save();
      setEditor(null);
      await invalidateFinanceQueries(client);
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };
  const trimmed = name.trim();
  const unchanged = !!editor && "name" in editor && editor.name === trimmed;
  const save = () => {
    if (!editor || !trimmed || unchanged) return;
    switch (editor.kind) {
      case "new-group":
        return void run(async () => {
          const { createdId } = await createFinanceCategoryGroup({ name: trimmed });
          if (createdId) setExpanded((prev) => ({ ...prev, [createdId]: true }));
        }, "Couldn’t create group.");
      case "group":
        return void run(() => patchFinanceCategoryGroup(editor.id, { name: trimmed }), "Couldn’t rename group.");
      case "new-category":
        return void run(() => createFinanceCategory({ name: trimmed, groupId: editor.groupId }), "Couldn’t create category.");
      case "category":
        return void run(() => patchFinanceCategory(editor.id, { name: trimmed }), "Couldn’t rename category.");
    }
  };

  return (
    <View className="gap-3">
      {showQueryErrorBanner(offline, categoriesQuery.error) ? (
        <RetryBanner message={queryErrorMessage(categoriesQuery.error, "Couldn’t load categories.")}
          onPress={() => void refetchCategories()} />
      ) : null}
      {categoriesQuery.isPending && !categoriesQuery.data ? <ActivityIndicator /> : null}
      {categoriesQuery.data ? (
        <>
          {groups.length ? <Text variant="caption" className="px-1">Amounts show this month’s activity.</Text> : (
            <FinanceCard flush>
              <FinanceEmpty title="No categories yet" detail="Create a group to start organizing your spending." />
            </FinanceCard>
          )}
          {groups.map((group) => {
            const isOpen = !!expanded[group.id];
            const count = group.categories.length;
            return (
              <FinanceCard key={group.id} flush>
                <Pressable accessibilityRole="button" accessibilityLabel={group.name} accessibilityState={{ expanded: isOpen }}
                  onPress={() => setExpanded((prev) => ({ ...prev, [group.id]: !isOpen }))}
                  className="min-h-[56px] flex-row items-center gap-3 px-4 py-3 active:bg-muted/60">
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text variant="detail" weight="semibold" numberOfLines={1}>{group.name}</Text>
                    <Text variant="caption">{count === 1 ? "1 category" : `${count} categories`}</Text>
                  </View>
                  <Icon as={isOpen ? ChevronUpIcon : ChevronDownIcon} size={16} className="text-muted-foreground" />
                </Pressable>
                {isOpen ? (
                  <>
                    {group.categories.map((cat) => (
                      <FinanceRow key={cat.id} divider title={cat.name} value={cat.monthActualLabel === money(0) ? undefined : cat.monthActualLabel} valueTone="muted"
                        onPress={() => open({ kind: "category", id: cat.id, name: cat.name, groupName: group.name,
                          actual: cat.monthActualLabel })} />
                    ))}
                    <FinanceAddRow divider label="Add category"
                      onPress={() => open({ kind: "new-category", groupId: group.id, groupName: group.name })} />
                    <FinanceDivider />
                    <FinanceRow title="Rename group" accessibilityLabel={`Rename ${group.name}`}
                      onPress={() => open({ kind: "group", id: group.id, name: group.name })} />
                  </>
                ) : null}
              </FinanceCard>
            );
          })}
          <FinanceCard flush>
            <FinanceAddRow label="Add group" onPress={() => open({ kind: "new-group" })} />
          </FinanceCard>
        </>
      ) : null}

      <FinanceSheet open={!!editor} onClose={() => { if (!busy) setEditor(null); }} title={editor ? TITLES[editor.kind] : ""}>
        {editor ? (
          <>
            <TextField label="Name" accessibilityLabel="Name" size="compact" value={name} onChangeText={setName}
              autoFocus={!("name" in editor)} editable={!busy} returnKeyType="done" onSubmitEditing={save} />
            {"groupName" in editor ? (
              <FinanceCard className="gap-2">
                <AmountRow label="Group" value={editor.groupName} />
                {editor.kind === "category" ? <AmountRow label="This month" value={editor.actual} /> : null}
              </FinanceCard>
            ) : null}
            {error ? <Text variant="secondary" tone="destructive" accessibilityRole="alert">{error}</Text> : null}
            <Button label={"name" in editor ? "Save" : editor.kind === "new-group" ? "Add group" : "Add category"}
              loading={busy} disabled={!trimmed || unchanged} onPress={save} />
            {editor.kind === "category" ? (
              <Button label="Archive category" variant="ghost" disabled={busy}
                onPress={() => confirmAction(`Archive ${editor.name}?`, "It will no longer appear in your category lists.",
                  "Archive", () => void run(() => patchFinanceCategory(editor.id, { isArchived: true }), "Couldn’t archive category."))} />
            ) : null}
          </>
        ) : null}
      </FinanceSheet>
    </View>
  );
}
