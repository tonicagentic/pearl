import { useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";

import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { CheckIcon, ChevronLeftIcon, XIcon } from "@/components/ui/icons";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { Text } from "@/components/ui/text";
import { SearchField, TextField } from "@/components/ui/text-field";
import { billCadences } from "@/lib/finance/bill-input";
import { cn } from "@/lib/utils";
import { isTransferCategory } from "@/lib/finance/transaction-edit";
import { reviewBlocker } from "@/lib/finance/transaction-status";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import {
  fetchFinanceAccounts,
  fetchFinanceBills,
  fetchFinanceCategories,
  fetchFinanceMerchants,
  patchFinanceTransaction,
  reviewFinanceTransaction,
  type FinancesTransaction,
} from "@/src/finances-client";
import { HttpError } from "@/src/http";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import { patchFinanceRegisters, useFinanceQuery, useFinanceState } from "@/src/offline/finance-query";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import { FinanceButton as Button, FINANCE_GUTTER, FinanceCard, FinanceDivider, FinanceRow, FinanceSection, confirmAction, financeDate, humanize, tabular } from "./finance-ui";
import { ManualTransaction } from "./manual-transaction";
import { transactionAmount, transactionStatus, transactionTitle } from "./transaction-row";

type Props = {
  readonly transaction: FinancesTransaction;
  readonly onClose: () => void;
  readonly onRefresh: () => void;
  readonly staleReason?: string;
  readonly onConfirmed?: (row: FinancesTransaction) => void;
  readonly remainsInList?: (row: FinancesTransaction) => boolean;
};

type Picker = "Category" | "Merchant" | "Bill" | "Transfer account";
type Choice = { id: string; label: string; detail?: string; search?: string };
type ChoiceGroup = { id?: string; label?: string; options: Choice[] };

function SearchableChoices({ title, groups, currentId, onSelect, onBack, error, loading }: {
  title: Picker;
  groups: ChoiceGroup[];
  currentId: string;
  onSelect: (id: string) => void;
  onBack: () => void;
  error?: string;
  loading: boolean;
}) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const visible = groups.map(group => ({
    ...group,
    options: group.options.filter(option =>
      `${group.label ?? ""} ${option.label} ${option.detail ?? ""} ${option.search ?? ""}`.toLowerCase().includes(needle)),
  })).filter(group => group.options.length > 0);

  return (
    <>
      <View className="gap-3 px-5 pb-2 pt-4">
        <View className="flex-row items-center gap-2">
          <IconButton icon={ChevronLeftIcon} label="Back to transaction" size="sm" shape="circle" onPress={onBack} />
          <Text variant="title" accessibilityRole="header">{title}</Text>
        </View>
        <SearchField returnKeyType="search" accessibilityLabel={`Search ${title.toLowerCase()} options`}
          placeholder="Search" value={search} onChangeText={setSearch} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}
        contentContainerStyle={{ padding: FINANCE_GUTTER, paddingTop: 8, gap: 16 }}>
        {error ? <Text variant="secondary">{error}</Text>
          : loading ? <Text variant="secondary">Loading…</Text> : null}
        {visible.length === 0 && !loading && <Text variant="secondary">No matches.</Text>}
        {visible.map((group, i) => (
          <View key={group.id ?? i} className="gap-1.5">
            {group.label && <Text variant="caption" weight="semibold" className="px-1">{group.label}</Text>}
            <FinanceCard flush>
              {group.options.map((option, index) => (
                <FinanceRow key={option.id} divider={index > 0} title={option.label} subtitle={option.detail}
                  chevron={false} selected={option.id === currentId}
                  accessibilityLabel={option.detail ? `${option.label}, ${option.detail}` : option.label}
                  trailing={option.id === currentId ? <Icon as={CheckIcon} size={16} className="text-foreground" /> : undefined}
                  onPress={() => onSelect(option.id)} />
              ))}
            </FinanceCard>
          </View>
        ))}
      </ScrollView>
    </>
  );
}

function draftFor(row: FinancesTransaction) {
  return {
    categoryId: row.category?.id ?? "",
    merchantId: row.merchant?.id ?? "",
    billId: row.billId ?? row.bill?.id ?? "",
    counterpartyAccountId: row.counterpartyAccount?.id ?? "",
    why: row.why ?? "",
  };
}

/** Holds the revision the user opened so a background refresh never overwrites a draft. */
export function TransactionDetailSheet({
  transaction, onClose, onRefresh, staleReason, onConfirmed, remainsInList,
}: Props) {
  const client = useQueryClient();
  const backgroundColor = usePearlScreenBackground();
  const { ready, pending, offline } = useFinanceState();
  const [row, setRow] = useState(transaction);
  const [draft, setDraft] = useState(() => draftFor(transaction));
  const [picker, setPicker] = useState<Picker | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [learn, setLearn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveConflict, setSaveConflict] = useState("");
  const [notice, setNotice] = useState("");

  const categories = useFinanceQuery({
    queryKey: queryKeys.financesCategories, queryFn: fetchFinanceCategories, staleTime: 60_000,
  });
  const merchants = useFinanceQuery({
    queryKey: queryKeys.financesMerchants, queryFn: fetchFinanceMerchants, staleTime: 60_000,
  });
  const bills = useFinanceQuery({
    queryKey: queryKeys.financesBills, queryFn: fetchFinanceBills, staleTime: 60_000,
  });
  const accounts = useFinanceQuery({
    queryKey: queryKeys.financesAccounts, queryFn: fetchFinanceAccounts, staleTime: 60_000,
  });
  const categoryGroups = categories.data?.groups ?? [];
  const allCategories = categoryGroups.flatMap(group => group.categories);
  const category = allCategories.find(c => c.id === draft.categoryId);
  const merchant = merchants.data?.merchants.find(m => m.id === draft.merchantId);
  const bill = bills.data?.bills.find(b => b.id === draft.billId);
  const otherAccounts = (accounts.data?.accounts ?? []).filter(a => a.id !== row.account?.id);
  const counterparty = otherAccounts.find(a => a.id === draft.counterpartyAccountId);
  const baseline = draftFor(row);
  // Send only changed fields so the offline outbox does not replay a stale copy.
  const fields = {
    ...(draft.categoryId !== baseline.categoryId && { categoryId: draft.categoryId || null }),
    ...(draft.merchantId !== baseline.merchantId && { merchantId: draft.merchantId || null }),
    ...(draft.billId !== baseline.billId && { billId: draft.billId || null }),
    ...(draft.counterpartyAccountId !== baseline.counterpartyAccountId && { counterpartyAccountId: draft.counterpartyAccountId || null }),
    ...(draft.why.trim() !== baseline.why.trim() && { why: draft.why.trim() || null }),
  };
  const dirty = Object.keys(fields).length > 0;
  const canLearn = Boolean(category && draft.categoryId !== baseline.categoryId &&
    category.slug !== "uncategorized" && !isTransferCategory(category.slug) &&
    !draft.counterpartyAccountId && (draft.merchantId || (!row.merchant && row.memo?.trim())));
  const conflict = saveConflict || (row.localPending && !pending
    ? "Sync finished while this entry was open. Reopen the latest version before editing." : "");
  const syncReason = offline ? "Reconnect to review or change merchant defaults."
    : pending ? "Wait for changes to sync before reviewing or setting a default."
    : staleReason || (!row.revision ? "Refresh and reopen this transaction before confirming changes." : null);
  const categoryChanged = draft.categoryId !== baseline.categoryId;
  const draftGroup = categoryGroups.find(g => g.categories.some(c => c.id === draft.categoryId));
  const reviewReason = conflict || syncReason || (correcting ? "Finish editing this transaction first."
    : dirty && row.status === "cleared" ? "Save changes before undoing the review."
    : row.status !== "cleared" ? reviewBlocker({
      pending: Boolean(row.pending || row.status === "pending"),
      plaidReviewReason: row.plaidReviewReason,
      categoryId: categoryChanged ? draft.categoryId || null : row.status === "inbox" ? null : row.category?.id ?? null,
      categorySlug: (categoryChanged ? category?.slug : row.category?.slug) ?? null,
      groupKind: categoryChanged ? draftGroup?.kind : row.category?.groupKind,
      uncategorizedId: null,
    }) : null);
  const saveBlocked = Boolean(busy || conflict || correcting || !dirty ||
    (offline && !ready) || (learn && canLearn && syncReason) || (!row.revision && !row.localPending));
  const canCorrect = ready && row.manual && !conflict && !row.pending && !row.plaidReviewReason &&
    !row.reconciledAt && !row.transferPairId && !row.counterpartyAccount && ["income", "expense"].includes(row.type);

  const combined = dirty && row.status !== "cleared";

  async function write(kind: "edit" | "review") {
    if (kind === "edit" ? saveBlocked : busy || reviewReason || (combined && saveBlocked)) return;
    setBusy(true);
    const edits = { ...fields, ...(canLearn && learn && { learnMerchant: true }) };
    try {
      const { item } = kind === "edit"
        ? await patchFinanceTransaction(row.id, edits, row)
        : combined ? await reviewFinanceTransaction(row.id, true, row, edits)
        : await reviewFinanceTransaction(row.id, row.status !== "cleared", row);
      if (item.localPending) {
        // A projection must not replace the confirmed register cache.
        onClose();
        return;
      }
      const updated = { ...row, ...item };
      patchFinanceRegisters(client, updated);
      setRow(updated);
      setDraft(draftFor(updated));
      setLearn(false);
      onConfirmed?.(updated);
      setNotice(remainsInList?.(updated) === false
        ? "Saved. This transaction no longer matches these filters."
        : combined && kind === "review" ? "Saved and marked reviewed." : kind === "review" ? (updated.status === "cleared" ? "Marked reviewed." : "Review undone.") : "Saved.");
      void invalidateFinanceQueries(client);
    } catch (cause) {
      if (cause instanceof HttpError && cause.status === 409) {
        setSaveConflict(cause.message);
        void invalidateFinanceQueries(client);
      } else {
        Alert.alert(kind === "edit" ? "Changes not saved" : "Review not saved",
          queryErrorMessage(cause, "Refresh this transaction and try again."));
      }
    } finally {
      setBusy(false);
    }
  }

  const choiceConfig = {
    Category: {
      query: categories, selected: draft.categoryId,
      groups: [
        { options: [{ id: "", label: "Uncategorized" }] },
        ...categoryGroups.filter(group => group.kind !== "inbox").map(group => ({
          id: group.id,
          label: group.name,
          options: group.categories.filter(c => c.slug !== "uncategorized")
            .map(c => ({ id: c.id, label: c.name, search: c.code ?? undefined })),
        })),
      ],
    },
    Merchant: {
      query: merchants, selected: draft.merchantId,
      groups: [{ options: [{ id: "", label: "No merchant" },
        ...(merchants.data?.merchants ?? []).map(m => ({
          id: m.id, label: m.name, search: m.domain ?? undefined,
        })),
      ] }],
    },
    Bill: {
      query: bills, selected: draft.billId,
      groups: [{ options: [{ id: "", label: "No bill" },
        ...(bills.data?.bills ?? []).map(b => ({
          id: b.id, label: b.name, detail: `${b.amountLabel} · ${billCadences.find(c => c.value === b.cadence)?.label ?? humanize(b.cadence)}${b.isActive ? "" : " · Archived"}`,
        })),
      ] }],
    },
    "Transfer account": {
      query: accounts, selected: draft.counterpartyAccountId,
      groups: [{ options: [{ id: "", label: "Not a transfer" },
        ...otherAccounts.map(a => ({ id: a.id, label: a.name, detail: a.institutionName ?? a.entityName })),
      ] }],
    },
  };

  function choose(kind: Picker, id: string) {
    if (id !== choiceConfig[kind].selected) {
      setDraft(previous => {
        switch (kind) {
          case "Category":
            return { ...previous, categoryId: id,
              ...(!isTransferCategory(allCategories.find(c => c.id === id)?.slug) && { counterpartyAccountId: "" }) };
          case "Merchant": return { ...previous, merchantId: id };
          case "Bill": return { ...previous, billId: id };
          case "Transfer account": {
            const slug = otherAccounts.find(a => a.id === id)?.type === "credit" ? "credit-card-payments" : "transfers";
            return { ...previous, counterpartyAccountId: id,
              categoryId: id ? allCategories.find(c => c.slug === slug)?.id ?? "" : "" };
          }
        }
      });
      if (kind !== "Bill") setLearn(false);
    }
    setPicker(null);
  }

  const amount = transactionAmount(row);
  const title = transactionTitle(row);
  const date = financeDate(row.date, { year: true, weekday: true });
  const editAction = (next: Picker) => busy || conflict || correcting ? undefined : () => setPicker(next);
  const currentPicker = picker ? choiceConfig[picker] : null;
  const requestClose = () => {
    if (busy) return;
    if (dirty && !conflict) confirmAction("Discard changes?", "Your edits to this transaction haven’t been saved.", "Discard", onClose);
    else onClose();
  };
  const status = row.localPending ? "Waiting to sync" : transactionStatus(row.status);
  const tone = row.localPending || row.status === "pending" ? "muted" : row.status === "cleared" ? "success" : "warning";
  const memo = row.memo?.trim() && row.memo.trim() !== title ? row.memo.trim() : null;
  const hint = conflict || (offline && !ready ? "Reconnect to edit or review this transaction." : reviewReason);
  const field = (kind: Picker, value: string | undefined, divider = true) => (
    <FinanceRow divider={divider} title={kind} value={value ?? "None"} valueTone="muted"
      accessibilityLabel={kind} accessibilityHint={value} onPress={editAction(kind)} />
  );

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={!dirty && !busy}
      onRequestClose={() => {
        if (busy) return;
        if (picker) setPicker(null);
        else if (correcting) setCorrecting(false);
        else requestClose();
      }}>
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor }}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
          {picker && currentPicker ? (
            <SearchableChoices key={picker} title={picker} groups={currentPicker.groups}
              currentId={currentPicker.selected} onBack={() => setPicker(null)} onSelect={id => choose(picker, id)}
              loading={currentPicker.query.isFetching && !currentPicker.query.data}
              error={!currentPicker.query.data && (offline ? "Reconnect to load more choices."
                : currentPicker.query.isError ? "Couldn’t load all choices. Reopen the transaction to retry." : undefined) || undefined} />
          ) : correcting && canCorrect ? (
            <>
              <View className="flex-row items-center gap-2 px-5 pb-2 pt-4">
                <IconButton icon={ChevronLeftIcon} label="Back to transaction" size="sm" shape="circle"
                  onPress={() => setCorrecting(false)} />
                <Text variant="title" accessibilityRole="header">Edit transaction</Text>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}
                contentContainerStyle={{ padding: FINANCE_GUTTER }}>
                <ManualTransaction row={row} accounts={accounts.data?.accounts ?? []} groups={categoryGroups} onDone={onClose} />
              </ScrollView>
            </>
          ) : (
            <>
              <View className="flex-row items-center justify-between px-5 pb-1 pt-4">
                <Badge label={status} tone={tone} />
                <IconButton icon={XIcon} label="Close" iconSize={16} size="sm" shape="circle" variant="muted"
                  onPress={requestClose} disabled={busy} />
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
                style={{ flex: 1 }} contentContainerStyle={{ gap: 20, padding: FINANCE_GUTTER, paddingTop: 12 }}>
                <View className="gap-1">
                  <Text variant="label" weight="semibold" accessibilityRole="header">{title}</Text>
                  <Text variant="display" weight="semibold" style={tabular}
                    className={row.amount > 0 ? "text-success" : undefined}>{amount}</Text>
                  <Text variant="secondary">{date}{row.account?.name ? ` · ${row.account.name}` : ""}</Text>
                  {row.balanceAfterLabel && <Text variant="caption">Estimated balance {row.balanceAfterLabel}</Text>}
                </View>
                <View className="gap-2">
                  <FinanceCard flush>
                    {field("Category", category && category.slug !== "uncategorized" ? category.name
                      : draft.categoryId && row.status !== "inbox" ? row.category?.name : "Uncategorized", false)}
                    {field("Merchant", merchant?.name ?? (draft.merchantId ? row.merchant?.name : "None"))}
                    {field("Bill", bill?.name ?? (draft.billId ? row.bill?.name ?? "Linked bill" : "None"))}
                    {field("Transfer account", counterparty?.name ?? (draft.counterpartyAccountId ? row.counterpartyAccount?.name : "None"))}
                  </FinanceCard>
                  {row.transferPairId && <Text variant="caption" className="px-1">Removing the transfer account unlinks both sides.</Text>}
                  {canLearn && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: learn }}
                    disabled={busy || Boolean(syncReason && !learn)} onPress={() => setLearn(value => !value)}
                    className="min-h-11 flex-row items-center gap-2.5 px-1 py-1">
                    <View className={cn("size-5 items-center justify-center rounded-md border",
                      learn ? "border-foreground bg-foreground" : "border-border")}>
                      {learn ? <Icon as={CheckIcon} size={13} className="text-background" /> : null}
                    </View>
                    <Text variant="secondary" tone="default" className="flex-1">
                      Always use this category for {merchant?.name ?? row.memo}
                    </Text>
                  </Pressable>}
                </View>
                <TextField label="Note" accessibilityLabel="Note" placeholder="Add a note" size="compact"
                  value={draft.why} editable={!busy && !correcting && !conflict} multiline
                  onChangeText={why => setDraft(previous => ({ ...previous, why }))} />
                {memo || row.contact?.name ? (
                  <FinanceSection title="Details">
                    <FinanceCard flush>
                      {memo && <View className="gap-0.5 px-4 py-3">
                        <Text variant="caption">Bank description</Text>
                        <Text variant="detail">{memo}</Text>
                      </View>}
                      {memo && row.contact?.name ? <FinanceDivider /> : null}
                      {row.contact?.name && <FinanceRow title="Contact" value={row.contact.name} valueTone="muted" />}
                    </FinanceCard>
                  </FinanceSection>
                ) : null}
                {canCorrect && <Button label="Edit or delete transaction" variant="secondary" disabled={busy || dirty}
                  onPress={() => setCorrecting(true)} />}
              </ScrollView>
              <View className="gap-2 border-t border-border px-5 pb-2 pt-3">
                {pending && <OfflineBanner compact className="px-0" />}
                {notice && !dirty && !conflict && !row.localPending &&
                  <Text variant="caption" accessibilityLiveRegion="polite">{notice}</Text>}
                {hint ? <Text variant="caption" tone={conflict ? "destructive" : "muted"}>{hint}</Text> : null}
                {conflict && <Button label="Discard draft and reload" variant="secondary" disabled={offline}
                  onPress={() => { onClose(); onRefresh(); }} />}
                {combined ? (
                  <View className="gap-2">
                    {!syncReason && !conflict ? (
                      <Button label="Save and mark reviewed" disabled={Boolean(saveBlocked || reviewReason)}
                        onPress={() => void write("review")} />
                    ) : null}
                    <Button label={busy ? "Saving…" : "Save"} variant={!syncReason && !conflict ? "secondary" : "primary"}
                      disabled={saveBlocked} onPress={() => void write("edit")} />
                  </View>
                ) : dirty ? (
                  <Button label={busy ? "Saving…" : "Save"} disabled={saveBlocked} onPress={() => void write("edit")} />
                ) : (
                  <Button label={row.status === "cleared" ? "Undo review" : "Mark reviewed"}
                    variant={row.status === "cleared" ? "secondary" : "primary"} disabled={Boolean(busy || reviewReason)}
                    onPress={() => void write("review")} />
                )}
              </View>
            </>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
