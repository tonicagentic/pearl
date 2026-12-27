import { useMemo, useState } from "react";
import { View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import { FinanceTargetPicker } from "@/components/finances/finance-target-picker";
import { MerchantMark } from "@/components/finances/merchant-mark";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { SearchField, TextField } from "@/components/ui/text-field";
import { previewRule, type RulePreview } from "@/src/finance-automation";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import {
  createFinanceBankRule,
  createFinanceContact,
  createFinanceMerchant,
  deleteFinanceBankRule,
  deleteFinanceContact,
  deleteFinanceMerchant,
  fetchFinanceBankRules,
  fetchFinanceCategories,
  fetchFinanceContacts,
  fetchFinanceMerchants,
  patchFinanceBankRule,
  patchFinanceContact,
  patchFinanceMerchant,
  reorderFinanceBankRules,
  type FinanceBankRule,
  type FinanceContact,
  type FinanceMerchant,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import {
  FinanceButton as Button, AmountRow, ChoiceChips, FinanceAddRow, FinanceCard, FinanceEmpty, FinanceRow, FinanceSheet,
  SegmentedControl, confirmAction, financeDate, humanize, money,
} from "./finance-ui";

export type ClassifySegment = "merchants" | "contacts" | "rules";

const SEGMENTS = [
  { value: "merchants", label: "Merchants" },
  { value: "contacts", label: "Contacts" },
  { value: "rules", label: "Rules" },
] as const;

const MATCH_TYPES = [
  { value: "contains", label: "Contains" },
  { value: "starts_with", label: "Starts with" },
  { value: "exact", label: "Exactly matches" },
];

const matchLabel = (type: string) => MATCH_TYPES.find((m) => m.value === type)?.label ?? humanize(type);

type Editor =
  | { kind: "merchant"; row?: FinanceMerchant }
  | { kind: "contact"; row?: FinanceContact }
  | { kind: "rule"; id?: string };

type Save = (job: () => Promise<unknown>, fallback: string, close?: boolean) => Promise<void>;
type Option = { id: string; name: string; groupName?: string };

function MerchantForm({ row, contacts, categories, busy, save }: {
  row?: FinanceMerchant; contacts: Option[]; categories: Option[]; busy: boolean; save: Save;
}) {
  const [name, setName] = useState(row?.name ?? "");
  const [keys, setKeys] = useState(row?.keys.map((k) => k.key).join(", ") ?? "");
  const [contactId, setContactId] = useState(row?.defaultContactId ?? "");
  const [categoryId, setCategoryId] = useState(row?.defaultCategoryId ?? "");
  const input = {
    name: name.trim(),
    keys: keys.split(",").map((k) => k.trim()).filter(Boolean),
    defaultContactId: contactId || null,
    defaultCategoryId: categoryId || null,
  };
  return (
    <>
      <TextField label="Name" accessibilityLabel="Name" size="compact" value={name} onChangeText={setName} editable={!busy} />
      <TextField label="Bank descriptions" accessibilityLabel="Bank descriptions" size="compact" value={keys}
        onChangeText={setKeys} editable={!busy} autoCapitalize="none" autoCorrect={false}
        helperText="Text that appears on your statement. Separate several with commas." />
      <FinanceTargetPicker label="Default category" options={categories} value={categoryId} onChange={setCategoryId}
        emptyLabel="None" disabled={busy} />
      <FinanceTargetPicker label="Default contact" options={contacts} value={contactId} onChange={setContactId}
        emptyLabel="None" disabled={busy} />
      <Button label={row ? "Save" : "Add merchant"} loading={busy} disabled={!input.name}
        onPress={() => void save(() => row ? patchFinanceMerchant(row.id, input) : createFinanceMerchant(input),
          "Couldn’t save merchant.")} />
      {row ? (
        <Button label="Delete merchant" variant="ghost" disabled={busy}
          onPress={() => confirmAction(`Delete ${row.name}?`, undefined, "Delete",
            () => void save(() => deleteFinanceMerchant(row.id), "Couldn’t delete merchant."))} />
      ) : null}
    </>
  );
}

function ContactForm({ row, busy, save }: { row?: FinanceContact; busy: boolean; save: Save }) {
  const [name, setName] = useState(row?.name ?? "");
  const trimmed = name.trim();
  return (
    <>
      <TextField label="Name" accessibilityLabel="Name" size="compact" value={name} onChangeText={setName}
        editable={!busy} autoFocus={!row} />
      <Button label={row ? "Save" : "Add contact"} loading={busy} disabled={!trimmed || trimmed === row?.name}
        onPress={() => void save(() => row ? patchFinanceContact(row.id, { name: trimmed }) : createFinanceContact({ name: trimmed }),
          "Couldn’t save contact.")} />
      {row ? (
        <Button label="Delete contact" variant="ghost" disabled={busy}
          onPress={() => confirmAction(`Delete ${row.name}?`, undefined, "Delete",
            () => void save(() => deleteFinanceContact(row.id), "Couldn’t delete contact."))} />
      ) : null}
    </>
  );
}

function RuleForm({ contacts, categories, merchants, version, busy, offline, pending, save, onError }: {
  contacts: Option[]; categories: Option[]; merchants: Option[]; version: string;
  busy: boolean; offline: boolean; pending: boolean; save: Save; onError: (message: string | null) => void;
}) {
  const [name, setName] = useState("");
  const [pattern, setPattern] = useState("");
  const [matchType, setMatchType] = useState("contains");
  const [categoryId, setCategoryId] = useState("");
  const [contactId, setContactId] = useState("");
  const [merchantId, setMerchantId] = useState("");
  const [note, setNote] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{ key: string; data: RulePreview } | null>(null);
  const draft = {
    name: name.trim(), pattern: pattern.trim(), matchType,
    contactId: contactId || null, categoryId: categoryId || null,
    merchantId: merchantId || null, why: note.trim() || null,
  };
  const key = JSON.stringify([draft, version]);
  const current = preview?.key === key ? preview.data : null;
  const valid = !!(draft.name && draft.pattern && (categoryId || contactId || merchantId || draft.why));
  const later = offline || pending;
  const working = busy || previewing;
  const submit = async () => {
    if (!current && !later) {
      setPreviewing(true);
      onError(null);
      try {
        setPreview({ key, data: await previewRule(draft) });
      } catch (err) {
        onError(err instanceof Error ? err.message : "Couldn’t preview rule.");
      } finally {
        setPreviewing(false);
      }
      return;
    }
    await save(() => createFinanceBankRule({ ...draft, enabled: !later }), "Couldn’t create rule.");
  };
  return (
    <>
      <TextField label="Rule name" accessibilityLabel="Rule name" size="compact" value={name} onChangeText={setName}
        editable={!working} />
      <View className="gap-1.5">
        <Text variant="caption" weight="medium" className="px-0.5">When the bank description</Text>
        <ChoiceChips label="Match" options={MATCH_TYPES} value={matchType} onChange={setMatchType} disabled={working} />
      </View>
      <TextField label="Text to match" accessibilityLabel="Text to match" size="compact" value={pattern}
        onChangeText={setPattern} editable={!working} autoCapitalize="none" autoCorrect={false} />
      <Text variant="secondary">Then set at least one of these on matching uncategorized transactions.</Text>
      <FinanceTargetPicker label="Category" value={categoryId} onChange={setCategoryId} options={categories} disabled={working} />
      <FinanceTargetPicker label="Merchant" value={merchantId} onChange={setMerchantId} options={merchants} disabled={working} />
      <FinanceTargetPicker label="Contact" value={contactId} onChange={setContactId} options={contacts} disabled={working} />
      <TextField label="Note" accessibilityLabel="Note" size="compact" value={note} onChangeText={setNote}
        placeholder="Optional" editable={!working} />
      {later ? <Text variant="secondary">This rule will be saved turned off. Reconnect to preview matches.</Text> : null}
      {current ? (
        <FinanceCard className="gap-2">
          <Text variant="detail" weight="semibold">
            {current.count === 1 ? "1 matching transaction" : `${current.count} matching transactions`}
          </Text>
          <Text variant="caption">
            Checked {current.checked} uncategorized {current.checked === 1 ? "transaction" : "transactions"}.
            {current.shadowed ? ` ${current.shadowed} already matched an earlier rule.` : ""}
          </Text>
          {current.examples.map((example) => (
            <AmountRow key={example.id} label={example.memo || example.accountName}
              detail={`${financeDate(example.date)} · ${example.accountName}`}
              value={money(example.amount, { currency: example.currency })} />
          ))}
        </FinanceCard>
      ) : null}
      <Button label={later ? "Save turned off" : current ? "Save and turn on" : "Preview matches"}
        loading={working} disabled={!valid} onPress={() => void submit()} />
    </>
  );
}

function RuleDetail({ rule, rules, busy, save }: { rule: FinanceBankRule; rules: FinanceBankRule[]; busy: boolean; save: Save }) {
  const index = rules.findIndex((r) => r.id === rule.id);
  const move = (delta: number) => {
    const ids = rules.map((r) => r.id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    void save(() => reorderFinanceBankRules(ids), "Couldn’t reorder rules.", false);
  };
  return (
    <>
      <FinanceCard flush>
        {[
          ["Bank description", `${matchLabel(rule.matchType)} “${rule.pattern}”`],
          ["Category", rule.category?.name],
          ["Merchant", rule.merchant?.name],
          ["Contact", rule.contact?.name],
          ["Note", rule.why],
          ["Status", rule.enabled ? "On" : "Off"],
          ["Priority", `${index + 1} of ${rules.length}`],
        ].filter(([, value]) => value).map(([label, value], i) => (
          <FinanceRow key={label} divider={i > 0} title={label!} subtitle={value} />
        ))}
      </FinanceCard>
      <Button label={rule.enabled ? "Turn off" : "Turn on"} variant="secondary" disabled={busy}
        onPress={() => void save(() => patchFinanceBankRule(rule.id, { enabled: !rule.enabled }), "Couldn’t update rule.", false)} />
      {rules.length > 1 ? (
        <View className="flex-row gap-2">
          <Button label="Move up" variant="secondary" size="inline" disabled={busy || index <= 0} onPress={() => move(-1)} />
          <Button label="Move down" variant="secondary" size="inline" disabled={busy || index >= rules.length - 1}
            onPress={() => move(1)} />
        </View>
      ) : null}
      <Button label="Delete rule" variant="ghost" disabled={busy}
        onPress={() => confirmAction(`Delete ${rule.name}?`, undefined, "Delete",
          () => void save(() => deleteFinanceBankRule(rule.id), "Couldn’t delete rule."))} />
    </>
  );
}

export function FinancesClassifyScreen({
  initialSegment = "merchants",
}: {
  readonly initialSegment?: ClassifySegment;
} = {}) {
  const { offline } = useNetworkStatus();
  const { ready, pending } = useFinanceState();
  const unavailable = offline && !ready;
  const client = useQueryClient();
  const [segment, setSegment] = useState<ClassifySegment>(initialSegment);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const contactsQuery = useQuery({ queryKey: queryKeys.financesContacts, queryFn: fetchFinanceContacts, staleTime: 30_000 });
  const merchantsQuery = useQuery({ queryKey: queryKeys.financesMerchants, queryFn: fetchFinanceMerchants, staleTime: 30_000 });
  const rulesQuery = useQuery({ queryKey: queryKeys.financesBankRules, queryFn: fetchFinanceBankRules, staleTime: 30_000 });
  const categoriesQuery = useQuery({ queryKey: queryKeys.financesCategories, queryFn: fetchFinanceCategories, staleTime: 60_000 });
  const queries = [contactsQuery, merchantsQuery, rulesQuery, categoriesQuery];

  const contacts = contactsQuery.data?.contacts ?? [];
  const merchants = merchantsQuery.data?.merchants ?? [];
  const rules = useMemo(() => [...(rulesQuery.data?.rules ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [rulesQuery.data?.rules]);
  const categories = useMemo(() => (categoriesQuery.data?.groups ?? []).flatMap((g) =>
    g.categories.filter((c) => c.slug !== "uncategorized").map((c) => ({ id: c.id, name: c.name, groupName: g.name }))),
  [categoriesQuery.data]);

  const missing = queries.some((q) => !q.data);
  const loadError = queries.find((q) => q.error)?.error;
  const showError = showQueryErrorBanner(offline, loadError);
  const refreshAll = () => Promise.all(queries.map((q) => q.refetch()));
  const version = queries.map((q) => q.dataUpdatedAt).join(":");

  const open = (next: Editor | null) => {
    setError(null);
    setEditor(next);
  };
  const save: Save = async (job, fallback, close = true) => {
    if (busy || unavailable) return;
    setBusy(true);
    setError(null);
    try {
      await job();
      if (close) setEditor(null);
      await invalidateFinanceQueries(client);
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  if (missing) {
    if (showError) {
      return (
        <SheetScaffold>
          <ErrorState title="Couldn’t load this page" message={queryErrorMessage(loadError, "Try again in a moment.")}
            onRetry={() => void refreshAll()} />
        </SheetScaffold>
      );
    }
    if (offline) return <SheetScaffold><ErrorState variant="offline" /></SheetScaffold>;
    return <LoadingCenter />;
  }

  const query = search.trim().toLowerCase();
  const matches = (name: string) => !query || name.toLowerCase().includes(query);
  const shownMerchants = merchants.filter((m) => matches(m.name));
  const shownContacts = contacts.filter((c) => matches(c.name));
  const rule = editor?.kind === "rule" && editor.id ? rules.find((r) => r.id === editor.id) : undefined;
  const title = !editor ? ""
    : editor.kind === "merchant" ? (editor.row ? "Edit merchant" : "New merchant")
    : editor.kind === "contact" ? (editor.row ? "Edit contact" : "New contact")
    : rule ? rule.name : "New rule";
  const locked = busy || unavailable;

  return (
    <SheetScaffold onRefresh={offline ? undefined : () => void refreshAll()}
      refreshing={queries.some((q) => q.isRefetching)}>
      <SegmentedControl options={SEGMENTS} value={segment} onChange={(next) => { setSegment(next); setSearch(""); }} />
      {showError ? (
        <RetryBanner message={queryErrorMessage(loadError, "Couldn’t refresh.")} onPress={() => void refreshAll()} />
      ) : null}

      {segment === "merchants" ? (
        <View className="gap-3">
          <Text variant="secondary" className="px-1">Recognize businesses and set their default category.</Text>
          {merchants.length > 8 ? (
            <SearchField placeholder="Search merchants" accessibilityLabel="Search merchants" value={search} onChangeText={setSearch} />
          ) : null}
          <FinanceCard flush>
            {!merchants.length ? <FinanceEmpty title="No merchants yet" /> : null}
            {merchants.length && !shownMerchants.length ? <FinanceEmpty title="No matches" /> : null}
            {shownMerchants.map((m, i) => (
              <FinanceRow key={m.id} divider={i > 0} title={m.name}
                leading={<MerchantMark domain={m.domain} categorySlug={m.defaultCategory?.slug} size={32} />}
                subtitle={[m.defaultCategory?.name ?? "No default category", m.defaultContact?.name].filter(Boolean).join(" · ")}
                disabled={locked} onPress={() => open({ kind: "merchant", row: m })} />
            ))}
            <FinanceAddRow divider label="Add merchant" disabled={locked} onPress={() => open({ kind: "merchant" })} />
          </FinanceCard>
        </View>
      ) : null}

      {segment === "contacts" ? (
        <View className="gap-3">
          <Text variant="secondary" className="px-1">People and businesses you pay or get paid by.</Text>
          {contacts.length > 8 ? (
            <SearchField placeholder="Search contacts" accessibilityLabel="Search contacts" value={search} onChangeText={setSearch} />
          ) : null}
          <FinanceCard flush>
            {!contacts.length ? <FinanceEmpty title="No contacts yet" /> : null}
            {contacts.length && !shownContacts.length ? <FinanceEmpty title="No matches" /> : null}
            {shownContacts.map((c, i) => (
              <FinanceRow key={c.id} divider={i > 0} title={c.name} subtitle={humanize(c.kind)}
                disabled={locked} onPress={() => open({ kind: "contact", row: c })} />
            ))}
            <FinanceAddRow divider label="Add contact" disabled={locked} onPress={() => open({ kind: "contact" })} />
          </FinanceCard>
        </View>
      ) : null}

      {segment === "rules" ? (
        <View className="gap-3">
          <Text variant="secondary" className="px-1">Automatically fill in uncategorized transactions. The first match wins.</Text>
          <FinanceCard flush>
            {!rules.length ? <FinanceEmpty title="No rules yet" /> : null}
            {rules.map((r, i) => (
              <FinanceRow key={r.id} divider={i > 0} title={r.name}
                subtitle={`${matchLabel(r.matchType)} “${r.pattern}” → ${[
                  r.category?.name, r.merchant?.name, r.contact?.name, r.why ? "Note" : null,
                ].filter(Boolean).join(", ") || "No changes"}`}
                trailing={r.enabled ? undefined : <Badge label="Off" className="self-center" />}
                disabled={locked} onPress={() => open({ kind: "rule", id: r.id })} />
            ))}
            <FinanceAddRow divider label="Add rule" disabled={locked} onPress={() => open({ kind: "rule" })} />
          </FinanceCard>
        </View>
      ) : null}

      <FinanceSheet open={!!editor && (editor.kind !== "rule" || !editor.id || !!rule)}
        onClose={() => { if (!busy) open(null); }} title={title}>
        {error ? <Text variant="secondary" tone="destructive" accessibilityRole="alert">{error}</Text> : null}
        {editor?.kind === "merchant" ? (
          <MerchantForm row={editor.row} contacts={contacts} categories={categories} busy={locked} save={save} />
        ) : editor?.kind === "contact" ? (
          <ContactForm row={editor.row} busy={locked} save={save} />
        ) : rule ? (
          <RuleDetail rule={rule} rules={rules} busy={locked} save={save} />
        ) : editor?.kind === "rule" ? (
          <RuleForm contacts={contacts} categories={categories} merchants={merchants} version={version}
            busy={locked} offline={offline} pending={pending} save={save} onError={setError} />
        ) : null}
      </FinanceSheet>
    </SheetScaffold>
  );
}
