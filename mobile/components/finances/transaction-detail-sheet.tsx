import { useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { formatReportMoney } from "@/lib/finance/report-policy";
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
import { ManualTransaction } from "./manual-transaction";

export function transactionTitle(row: FinancesTransaction) {
  return row.merchant?.name.trim() || row.memo?.trim() || "Transaction";
}

export function transactionAmount(row: FinancesTransaction) {
  return row.amountLabel ?? formatReportMoney(row.amount, { signed: true, currency: row.currency });
}

export function transactionStatus(status: FinancesTransaction["status"]) {
  switch (status) {
    case "pending": return "Pending";
    case "inbox": return "Needs category";
    case "categorized": return "Ready for review";
    case "cleared": return "Reviewed";
    default: return "Unknown";
  }
}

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
      <View className="gap-2 px-4 pb-2">
        <View className="flex-row items-center justify-between gap-3">
          <Text variant="title" accessibilityRole="header">{title}</Text>
          <Button label="Back to transaction" size="sm" variant="quiet" onPress={onBack} />
        </View>
        <TextField autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          accessibilityLabel={`Search ${title.toLowerCase()} options`} placeholder="Search"
          value={search} onChangeText={setSearch} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, gap: 12 }}>
        {error ? <Text tone="muted">{error}</Text>
          : loading ? <Text tone="muted">Loading choices…</Text> : null}
        {visible.length === 0 && !loading && <Text tone="muted">No matching choices.</Text>}
        {visible.map((group, i) => (
          <View key={group.id ?? i} className="gap-1">
            {group.label && <Text variant="caption" weight="semibold">{group.label}</Text>}
            <SettingsCard>
              {group.options.map((option, index) => (
                <Pressable key={option.id} accessibilityRole="button"
                  accessibilityState={{ selected: option.id === currentId }}
                  accessibilityLabel={option.detail ? `${option.label}, ${option.detail}` : option.label}
                  className={`min-h-12 flex-row items-center gap-3 px-3.5 py-2 active:bg-muted/80 ${
                    index < group.options.length - 1 ? "border-b border-border" : ""
                  }`}
                  onPress={() => onSelect(option.id)}>
                  <View className="flex-1">
                    <Text>{option.label}</Text>
                    {option.detail && <Text variant="caption">{option.detail}</Text>}
                  </View>
                  {option.id === currentId && <Text tone="primary">✓</Text>}
                </Pressable>
              ))}
            </SettingsCard>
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
  const reviewReason = conflict || syncReason || (correcting ? "Finish correcting the entry first."
    : dirty ? "Save changes before reviewing."
    : row.status !== "cleared" ? reviewBlocker({
      pending: Boolean(row.pending || row.status === "pending"),
      plaidReviewReason: row.plaidReviewReason,
      categoryId: row.status === "inbox" ? null : row.category?.id ?? null,
      categorySlug: row.category?.slug ?? null,
      groupKind: row.category?.groupKind,
      uncategorizedId: null,
    }) : null);
  const saveBlocked = Boolean(busy || conflict || correcting || !dirty ||
    (offline && !ready) || (learn && canLearn && syncReason) || (!row.revision && !row.localPending));
  const canCorrect = ready && row.manual && !conflict && !row.pending && !row.plaidReviewReason &&
    !row.reconciledAt && !row.transferPairId && !row.counterpartyAccount && ["income", "expense"].includes(row.type);

  async function write(kind: "edit" | "review") {
    if (kind === "edit" ? saveBlocked : busy || reviewReason) return;
    setBusy(true);
    try {
      const { item } = kind === "edit"
        ? await patchFinanceTransaction(row.id, { ...fields, ...(canLearn && learn && { learnMerchant: true }) }, row)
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
        : kind === "review" ? (updated.status === "cleared" ? "Marked reviewed." : "Review undone.") : "Saved.");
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
        ...categoryGroups.map(group => ({
          id: group.id,
          label: group.name,
          options: group.categories.map(c => ({ id: c.id, label: c.name, detail: c.code ?? undefined })),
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
          id: b.id, label: b.name, detail: `${b.amountLabel} · ${b.cadence}${b.isActive ? "" : " · inactive"}`,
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
  const date = new Date(row.date).toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric",
  });
  const editAction = (next: Picker) => busy || conflict || correcting ? undefined : () => setPicker(next);
  const currentPicker = picker ? choiceConfig[picker] : null;

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => {
      if (!busy) { if (picker) setPicker(null); else onClose(); }
    }}>
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor }}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
          {picker && currentPicker ? (
            <SearchableChoices key={picker} title={picker} groups={currentPicker.groups}
              currentId={currentPicker.selected} onBack={() => setPicker(null)} onSelect={id => choose(picker, id)}
              loading={currentPicker.query.isFetching && !currentPicker.query.data}
              error={!currentPicker.query.data && (offline ? "Reconnect to load more choices."
                : currentPicker.query.isError ? "Couldn’t load all choices. Reopen the transaction to retry." : undefined) || undefined} />
          ) : (
            <>
              <View className="flex-row items-center justify-between px-4 pb-1">
                <Text variant="secondary" weight="semibold">Transaction</Text>
                <Button label="Close" size="sm" variant="quiet" onPress={onClose} disabled={busy} />
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
                style={{ flex: 1 }} contentContainerStyle={{ gap: 16, padding: 16 }}>
                <View className="gap-1">
                  <Text variant="title" accessibilityRole="header">{title}</Text>
                  <Text variant="display" className={`tabular-nums ${row.amount > 0 ? "text-emerald-600 dark:text-emerald-400" : ""}`}>
                    {amount}
                  </Text>
                  <Text variant="secondary">{date}{row.account?.name ? ` · ${row.account.name}` : ""}</Text>
                  {row.balanceAfterLabel && <Text variant="caption">Estimated balance {row.balanceAfterLabel}</Text>}
                </View>
                <View className="gap-1.5">
                  <Text variant="caption" weight="semibold">Classification</Text>
                  <SettingsCard>
                    <SettingsRow label="Category" showSeparator onPress={editAction("Category")}
                      detail={category ? [category.code, category.name].filter(Boolean).join(" · ")
                        : draft.categoryId ? row.category?.name : "Uncategorized"} />
                    <SettingsRow label="Merchant" showSeparator onPress={editAction("Merchant")}
                      detail={merchant?.name ?? (draft.merchantId ? row.merchant?.name : "None")} />
                    <SettingsRow label="Bill" showSeparator onPress={editAction("Bill")}
                      detail={bill?.name ?? (draft.billId ? row.bill?.name ?? "Linked bill" : "None")} />
                    <SettingsRow label="Transfer account" onPress={editAction("Transfer account")}
                      detail={counterparty?.name ?? (draft.counterpartyAccountId ? row.counterpartyAccount?.name : "None")} />
                  </SettingsCard>
                  {row.transferPairId && <Text variant="caption">Removing the transfer account unlinks both sides.</Text>}
                  {canLearn && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: learn }}
                    disabled={busy || Boolean(syncReason && !learn)} onPress={() => setLearn(value => !value)}
                    className="min-h-11 justify-center py-1">
                    <Text variant="secondary">{learn ? "☑" : "☐"} Set as the default category for {merchant?.name ?? row.memo}.</Text>
                  </Pressable>}
                </View>
                <View className="gap-1.5">
                  <Text variant="caption" weight="semibold">Details</Text>
                  <SettingsCard>
                    <SettingsRow label="Review status" detail={row.localPending ? "Waiting to sync" : transactionStatus(row.status)}
                      showSeparator={Boolean(row.memo?.trim() && row.memo.trim() !== title || row.contact?.name)} />
                    {row.memo?.trim() && row.memo.trim() !== title &&
                      <SettingsRow label="Memo" detail={row.memo.trim()} showSeparator={Boolean(row.contact?.name)} />}
                    {row.contact?.name && <SettingsRow label="Contact" detail={row.contact.name} />}
                  </SettingsCard>
                  <TextField label="Why (optional)" accessibilityLabel="Why (optional)" placeholder="Short note"
                    value={draft.why} editable={!busy && !correcting && !conflict} multiline
                    onChangeText={why => setDraft(previous => ({ ...previous, why }))} />
                </View>
                {canCorrect && (correcting
                  ? <ManualTransaction row={row} accounts={accounts.data?.accounts ?? []} groups={categoryGroups} onDone={onClose} />
                  : <Button label="Correct or delete entry" variant="secondary" disabled={busy} onPress={() => setCorrecting(true)} />)}
              </ScrollView>
              {(!correcting || !canCorrect) && <View className="gap-2 border-t border-border px-4 pb-2 pt-3">
                {pending && <OfflineBanner compact />}
                {notice && !dirty && !conflict && !row.localPending &&
                  <Text variant="caption" accessibilityLiveRegion="polite">{notice}</Text>}
                <Text variant="caption" tone={conflict ? "destructive" : "muted"}>
                  {conflict || (offline && !ready ? "Reconnect to edit or review. This register isn’t downloaded."
                    : reviewReason || "Review doesn’t verify a bank statement.")}
                </Text>
                {conflict && <Button label="Discard draft and reload" variant="secondary" disabled={offline}
                  onPress={() => { onClose(); onRefresh(); }} />}
                <View className="gap-2">
                  {dirty && <Button label={busy ? "Saving…" : learn && canLearn ? "Save and set default"
                    : offline || ready ? "Queue edit" : "Save transaction"}
                    disabled={saveBlocked} onPress={() => void write("edit")} />}
                  <Button label={row.status === "cleared" ? "Undo review" : "Mark reviewed"}
                    variant={dirty ? "secondary" : "primary"} disabled={Boolean(busy || reviewReason)}
                    onPress={() => void write("review")} />
                </View>
              </View>}
            </>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
