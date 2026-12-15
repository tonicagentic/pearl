import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { fetchAutomationReview, resolveReview } from "@/src/finance-automation";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { fetchFinanceCategories } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryKeys } from "@/src/query-client";
import { FinanceTargetPicker } from "./finance-target-picker";

const titles = {
  classification: "Automatic classification",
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
  const [expanded, setExpanded] = useState(false);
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
  return (
    <View style={{ gap: 6 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        style={{ paddingVertical: 10 }} onPress={() => setExpanded(!expanded)}>
        <Text weight="semibold">Automation &amp; matches {expanded ? "▴" : "▾"}</Text>
        <Text variant="secondary">
          {offline ? "Offline · Reconnect to check changes."
            : reviews.isError ? "Could not refresh automation changes."
            : reviews.isPending ? "Checking for changes…"
            : items.length || offset ? "Check possible matches, correct categories or undo changes."
            : "No automation changes awaiting review."}
        </Text>
      </Pressable>
      {reviews.isError && !offline ? <Action label="Retry" onPress={() => void reviews.refetch()} /> : null}
      {expanded ? (
        <>
          {reviews.isFetching || mutation.isPending ? <ActivityIndicator /> : null}
          {items.map((item) => (
            <View key={item.id} className="rounded-xl border border-border p-3" style={{ gap: 8 }}>
              <Text weight="medium">{titles[item.kind]}</Text>
              <Text variant="secondary">{item.reason}</Text>
              {item.legs.map((leg) => (
                <View key={leg.id}>
                  <Text variant="detail">{leg.memo || "Transaction"} · {leg.currency} {leg.amount.toFixed(2)}</Text>
                  <Text variant="secondary">{leg.account} · {leg.date}</Text>
                  <Text variant="secondary" tone="default">{leg.description}</Text>
                </View>
              ))}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Action label={item.kind === "duplicate" || item.kind === "possible_transfer" ? "Keep separate" : "Keep change"}
                  disabled={busy} onPress={() => mutation.mutate({ id: item.id, action: "keep" })} />
                {item.kind === "classification" || item.kind === "pair" ? (
                  <Action label={item.kind === "pair" ? "Undo both legs" : "Undo"}
                    disabled={busy} onPress={() => mutation.mutate({ id: item.id, action: "undo" })} />
                ) : null}
                {item.canPair ? (
                  <Action label="Pair as transfer" disabled={busy}
                    onPress={() => mutation.mutate({ id: item.id, action: "pair" })} />
                ) : null}
                {item.kind === "classification" ? (
                  <Action label={correcting === item.id ? "Cancel" : "Correct"} disabled={busy}
                    onPress={() => { setCategoryId(""); setCorrecting(correcting === item.id ? "" : item.id); }} />
                ) : null}
              </View>
              {correcting === item.id ? (
                <>
                  <Text variant="secondary">Undo the automatic changes and set only this category.</Text>
                  {categories.isError ? <Action label="Retry categories" onPress={() => void categories.refetch()} />
                    : categories.isPending ? <ActivityIndicator /> : (
                      <FinanceTargetPicker label="Category" emptyLabel="Choose a category"
                        value={categoryId} onChange={setCategoryId}
                        options={categories.data.groups.flatMap((g) => g.categories
                          .filter((c) => c.slug !== "uncategorized").map((c) => ({ ...c, groupName: g.name })))} />
                    )}
                  <Action label="Save correction" disabled={busy || !categoryId}
                    onPress={() => mutation.mutate({ id: item.id, action: "correct", categoryId })} />
                </>
              ) : null}
              {mutation.error && mutation.variables.id === item.id ? (
                <Text variant="secondary" tone="destructive">{mutation.error.message}</Text>
              ) : null}
            </View>
          ))}
          <View style={{ flexDirection: "row", gap: 18 }}>
            {offset > 0 ? <Action label="Previous" disabled={busy} onPress={() => setOffset(offset - 10)} /> : null}
            {reviews.data?.hasMore ? <Action label="Next" disabled={busy} onPress={() => setOffset(offset + items.length)} /> : null}
          </View>
        </>
      ) : null}
    </View>
  );
}
