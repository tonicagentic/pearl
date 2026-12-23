import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { authedJson } from "@/src/http";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { useNetworkStatus } from "@/src/network-status";

const actions = {
  keep: ["Keep entry", "Accept these bank details and leave this entry in the register. This does not mark it reviewed."],
  import: ["Add to register", "This may overlap with existing history. Only add it if it is a separate transaction."],
  skip: ["Skip import", "Leave this entry out of the register. Existing transactions will not change."],
} as const;

type Decision = keyof typeof actions;
type Change = {
  id: string;
  accountName: string;
  memo: string | null;
  currency: string;
  amount: number;
  date: string;
  pending: boolean;
  held: boolean;
  reason: string;
  actions: Decision[];
};
type Page = { items: Change[]; nextCursor: string | null };
const url = "/api/v1/plaid/reviews";

export function BankChangeReview() {
  const { offline } = useNetworkStatus();
  const client = useQueryClient();
  const changes = useInfiniteQuery({
    queryKey: ["finances-bank-changes"],
    initialPageParam: "",
    queryFn: ({ pageParam }) => authedJson<Page>(`${url}?cursor=${encodeURIComponent(pageParam)}`),
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const resolve = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: (json: { id: string; action: Decision }) => authedJson(url, { method: "POST", json }),
    onSettled: () => invalidateFinanceQueries(client),
  });
  const rows = changes.data?.pages.flatMap(page => page.items) ?? [];
  if (!rows.length && !changes.error && !resolve.error) {
    return (
      <Text variant="caption" tone="muted" className="px-1">
        {offline ? "Go online to check for bank changes."
          : changes.isPending ? "Checking for bank changes…" : "No bank changes to review."}
      </Text>
    );
  }
  return (
    <View className="gap-3">
      {changes.error && <Button label="Reload bank changes" variant="secondary" disabled={offline}
        onPress={() => void changes.refetch()} />}
      {resolve.error && <Text tone="destructive">{resolve.error.message}</Text>}
      {rows.map(row => {
        const amount = /^[A-Z]{3}$/.test(row.currency)
          ? row.amount.toLocaleString("en-US", { style: "currency", currency: row.currency })
          : `${row.amount} ${row.currency}`;
        return (
          <View key={row.id} className="gap-2 rounded-2xl border border-border p-4">
            <Text variant="caption" tone="muted">{row.accountName} · {row.date}{row.pending ? " · Pending" : ""}</Text>
            <Text weight="medium">{row.memo || "Bank entry"} · {amount}</Text>
            <Text variant="secondary" tone="muted">
              {row.reason.replaceAll("_", " ")} · {row.held ? "Not imported" : "In register"}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {row.actions.map(action => {
                const [label, detail] = actions[action];
                return <Button key={action} size="sm" variant="secondary" label={label}
                  disabled={offline || resolve.isPending || changes.isFetching}
                  onPress={() => Alert.alert(`${label} · ${amount}?`, detail, [
                    { text: "Cancel", style: "cancel" },
                    { text: label, onPress: () => resolve.mutate({ id: row.id, action }) },
                  ])} />;
              })}
            </View>
          </View>
        );
      })}
      {changes.hasNextPage && <Button label="More bank changes" variant="quiet"
        disabled={offline || changes.isFetching} onPress={() => void changes.fetchNextPage()} />}
    </View>
  );
}
