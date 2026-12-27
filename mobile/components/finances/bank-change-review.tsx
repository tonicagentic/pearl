import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, View } from "react-native";
import { Text } from "@/components/ui/text";
import { authedJson } from "@/src/http";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { useNetworkStatus } from "@/src/network-status";
import { FinanceButton as Button, FinanceCard, FinanceSection, financeDate, humanize, tabular } from "./finance-ui";

const actions = {
  keep: ["Keep transaction", "Accept these bank details. The transaction will still need review."],
  import: ["Import", "This may duplicate an existing transaction. Only import it if it’s separate."],
  skip: ["Skip", "Leave this out of your transactions. Existing transactions won’t change."],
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

export function BankChangeReview({ hideEmpty = false }: { hideEmpty?: boolean } = {}) {
  const { offline } = useNetworkStatus();
  const client = useQueryClient();
  const changes = useInfiniteQuery({
    queryKey: ["finances-bank-changes"],
    initialPageParam: "",
    queryFn: ({ pageParam }) => authedJson<Page>(`${url}?cursor=${encodeURIComponent(pageParam)}`),
    getNextPageParam: page => page.nextCursor ?? undefined,
    enabled: !hideEmpty || !offline,
  });
  const resolve = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: (json: { id: string; action: Decision }) => authedJson(url, { method: "POST", json }),
    onSettled: () => invalidateFinanceQueries(client),
  });
  const rows = changes.data?.pages.flatMap(page => page.items) ?? [];
  if (hideEmpty && !rows.length && !resolve.error) return null;
  if (!rows.length && !changes.error && !resolve.error) {
    return (
      <Text variant="caption" tone="muted" className="px-1">
        {offline ? "Go online to check for bank changes."
          : changes.isPending ? "Checking for bank changes…" : "No bank changes to review."}
      </Text>
    );
  }
  const body = (
    <View className="gap-3">
      {changes.error && <Button label="Reload bank changes" variant="secondary" disabled={offline}
        onPress={() => void changes.refetch()} />}
      {resolve.error && <Text variant="secondary" tone="destructive">{resolve.error.message}</Text>}
      {rows.map(row => {
        const amount = /^[A-Z]{3}$/.test(row.currency)
          ? row.amount.toLocaleString("en-US", { style: "currency", currency: row.currency })
          : `${row.amount} ${row.currency}`;
        return (
          <FinanceCard key={row.id} className="gap-2">
            <View className="flex-row items-start justify-between gap-3">
              <Text variant="detail" weight="medium" className="min-w-0 flex-1">{row.memo || "Bank transaction"}</Text>
              <Text variant="detail" weight="medium" style={tabular}>{amount}</Text>
            </View>
            <Text variant="caption">{row.accountName} · {financeDate(row.date)}{row.pending ? " · Pending" : ""}</Text>
            <Text variant="secondary">
              {humanize(row.reason)} · {row.held ? "Not imported" : "Already imported"}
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
          </FinanceCard>
        );
      })}
      {changes.hasNextPage && <Button label="More bank changes" variant="quiet"
        disabled={offline || changes.isFetching} onPress={() => void changes.fetchNextPage()} />}
    </View>
  );
  return hideEmpty ? <FinanceSection title="Bank changes to review">{body}</FinanceSection> : body;
}
