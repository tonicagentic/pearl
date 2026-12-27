import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Text } from "@/components/ui/text";
import { fetchAutomationReview, resolveReview } from "@/src/finance-automation";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { fetchFinanceCategories } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryKeys } from "@/src/query-client";
import { FinanceTargetPicker } from "./finance-target-picker";
import { FinanceButton as Button, AmountRow, Disclosure, FinanceCard, financeDate, money } from "./finance-ui";

const titles = {
  classification: "Auto-categorized",
  pair: "Paired transfer",
  duplicate: "Possible duplicate",
  possible_transfer: "Possible transfer",
};

function Action({ label, onPress, disabled }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return <Button label={label} variant="secondary" size="sm" onPress={onPress} disabled={disabled} />;
}

export function FinanceAutomationReview() {
  const { offline } = useNetworkStatus();
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [correcting, setCorrecting] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const reviews = useQuery({
    queryKey: ["finances-automation", offset],
    queryFn: () => fetchAutomationReview(offset),
    staleTime: 0,
  });
  const categories = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories,
    enabled: !!correcting,
  });
  const mutation = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: resolveReview,
    onSuccess: () => {
      setCorrecting("");
      if (reviews.data?.items.length === 1) setOffset(Math.max(0, offset - 10));
    },
    onSettled: () => invalidateFinanceQueries(client),
  });
  const busy = offline || mutation.isPending || reviews.isFetching;
  const items = reviews.data?.items ?? [];
  if (offline) return null;
  if (reviews.isError) {
    return (
      <FinanceCard className="items-start gap-2">
        <Text variant="secondary">Couldn’t load automatic changes.</Text>
        <Action label="Retry" onPress={() => void reviews.refetch()} />
      </FinanceCard>
    );
  }
  if (!items.length && !offset) return null;
  return (
    <FinanceCard>
      <Disclosure label={`Automatic changes (${items.length}${reviews.data?.hasMore ? "+" : ""})`}>
        {reviews.isFetching || mutation.isPending ? <ActivityIndicator /> : null}
        {items.map((item) => (
          <View key={item.id} className="gap-2.5 border-t border-border pt-3">
            <View className="gap-0.5">
              <Text variant="detail" weight="semibold">{titles[item.kind]}</Text>
              <Text variant="secondary">{item.reason}</Text>
            </View>
            {item.legs.map((leg) => (
              <AmountRow key={leg.id} label={leg.memo || "Transaction"}
                detail={`${leg.account} · ${financeDate(leg.date)} · ${leg.description}`}
                value={money(leg.amount, { signed: true, currency: leg.currency })} />
            ))}
            <View className="flex-row flex-wrap gap-2">
              <Action label={item.kind === "duplicate" || item.kind === "possible_transfer" ? "Keep separate" : "Keep"}
                disabled={busy} onPress={() => mutation.mutate({ id: item.id, action: "keep" })} />
              {item.kind === "classification" || item.kind === "pair" ? (
                <Action label={item.kind === "pair" ? "Unlink transfer" : "Undo"}
                  disabled={busy} onPress={() => mutation.mutate({ id: item.id, action: "undo" })} />
              ) : null}
              {item.canPair ? (
                <Action label="Link as transfer" disabled={busy}
                  onPress={() => mutation.mutate({ id: item.id, action: "pair" })} />
              ) : null}
              {item.kind === "classification" ? (
                <Action label={correcting === item.id ? "Cancel" : "Change category"} disabled={busy}
                  onPress={() => { setCategoryId(""); setCorrecting(correcting === item.id ? "" : item.id); }} />
              ) : null}
            </View>
            {correcting === item.id ? (
              <>
                <Text variant="caption">This replaces the automatic changes with the category you choose.</Text>
                {categories.isError ? <Action label="Retry categories" onPress={() => void categories.refetch()} />
                  : categories.isPending ? <ActivityIndicator /> : (
                    <FinanceTargetPicker label="Category" emptyLabel="Choose a category" allowEmpty={false}
                      value={categoryId} onChange={setCategoryId}
                      options={categories.data.groups.flatMap((g) => g.categories
                        .filter((c) => c.slug !== "uncategorized").map((c) => ({ ...c, groupName: g.name })))} />
                  )}
                <Action label="Save category" disabled={busy || !categoryId}
                  onPress={() => mutation.mutate({ id: item.id, action: "correct", categoryId })} />
              </>
            ) : null}
            {mutation.error && mutation.variables.id === item.id ? (
              <Text variant="secondary" tone="destructive">{mutation.error.message}</Text>
            ) : null}
          </View>
        ))}
        {offset > 0 || reviews.data?.hasMore ? (
          <View className="flex-row gap-2">
            {offset > 0 ? <Action label="Previous" disabled={busy} onPress={() => setOffset(offset - 10)} /> : null}
            {reviews.data?.hasMore ? <Action label="Next" disabled={busy} onPress={() => setOffset(offset + items.length)} /> : null}
          </View>
        ) : null}
      </Disclosure>
    </FinanceCard>
  );
}
