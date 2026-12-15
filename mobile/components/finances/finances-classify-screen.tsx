import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { TextField } from "@/components/ui/text-field";
import { Text } from "@/components/ui/text";
import { MerchantMark } from "@/components/finances/merchant-mark";
import { FinanceTargetPicker } from "@/components/finances/finance-target-picker";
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
  patchFinanceMerchant,
  reorderFinanceBankRules,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

export type ClassifySegment = "merchants" | "contacts" | "rules";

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contactName, setContactName] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [merchantKeys, setMerchantKeys] = useState("");
  const [merchantContactId, setMerchantContactId] = useState("");
  const [merchantCategoryId, setMerchantCategoryId] = useState("");
  const [editingMerchantId, setEditingMerchantId] = useState<string | null>(
    null,
  );
  const [ruleName, setRuleName] = useState("");
  const [rulePattern, setRulePattern] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [contactId, setContactId] = useState("");
  const [merchantId, setMerchantId] = useState("");
  const [why, setWhy] = useState("");
  const [matchType, setMatchType] = useState("contains");
  const [preview, setPreview] = useState<{ key: string; data: RulePreview } | null>(null);

  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const contactsQuery = useQuery({
    queryKey: queryKeys.financesContacts,
    queryFn: fetchFinanceContacts,
    staleTime: 30_000,
  });
  const merchantsQuery = useQuery({
    queryKey: queryKeys.financesMerchants,
    queryFn: fetchFinanceMerchants,
    staleTime: 30_000,
  });
  const rulesQuery = useQuery({
    queryKey: queryKeys.financesBankRules,
    queryFn: fetchFinanceBankRules,
    staleTime: 30_000,
  });
  const categoriesQuery = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories,
    staleTime: 60_000,
  });

  const contacts = contactsQuery.data?.contacts ?? [];
  const merchants = merchantsQuery.data?.merchants ?? [];
  const rules = useMemo(
    () =>
      [...(rulesQuery.data?.rules ?? [])].sort(
        (a, b) => a.sortOrder - b.sortOrder,
      ),
    [rulesQuery.data?.rules],
  );
  const categories = useMemo(
    () =>
      (categoriesQuery.data?.groups ?? []).flatMap((g) =>
        g.categories.map((c) => ({
          ...c,
          groupName: g.name,
        })),
      ),
    [categoriesQuery.data],
  );

  const loading =
    (contactsQuery.isPending && !contactsQuery.data) ||
    (merchantsQuery.isPending && !merchantsQuery.data) ||
    (categoriesQuery.isPending && !categoriesQuery.data) ||
    (rulesQuery.isPending && !rulesQuery.data);

  const loadError = contactsQuery.error ?? merchantsQuery.error ?? rulesQuery.error ?? categoriesQuery.error;
  const showError = showQueryErrorBanner(offline, loadError);
  const draft = {
    name: ruleName.trim(), pattern: rulePattern.trim(), matchType,
    contactId: contactId || null, categoryId: categoryId || null,
    merchantId: merchantId || null, why: why.trim() || null,
  };
  const previewKey = JSON.stringify([draft, rulesQuery.dataUpdatedAt, contactsQuery.dataUpdatedAt,
    merchantsQuery.dataUpdatedAt, categoriesQuery.dataUpdatedAt]);
  const currentPreview = preview?.key === previewKey ? preview.data : null;
  const canPreview = !!(draft.name && draft.pattern && (categoryId || contactId || merchantId || draft.why));

  const refreshAll = async () => {
    await Promise.all([
      contactsQuery.refetch(),
      merchantsQuery.refetch(),
      rulesQuery.refetch(),
      categoriesQuery.refetch(),
    ]);
  };

  const updateRule = async (save: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await save();
      setPreview(null);
      await invalidateFinanceQueries(client);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update rule.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !offline && !showError) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor,
        }}
      >
        <ActivityIndicator />
      </View>
    );
  }

  if (showError || (offline && loading)) {
    return (
      <View style={{ padding: 16, backgroundColor }}>
        <Pressable onPress={() => void refreshAll()}>
          <Text variant="secondary" style={{ color: mutedColor }}>
            {offline ? "Reconnect to load classifications." : queryErrorMessage(loadError, "Failed to load classify data. Tap to retry.")}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1, backgroundColor }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40, gap: 12 }}
    >
      <Text variant="body" weight="semibold">
        Classify
      </Text>
      <Text variant="secondary" tone="muted">
        Merchants, contacts (Who), and bank rules for What / optional Why.
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(
          [
            ["merchants", "Merchants"],
            ["contacts", "Contacts"],
            ["rules", "Rules"],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setSegment(key)}
          >
            <Text
              variant="secondary"
              weight="medium"
              tone={segment === key ? "default" : "muted"}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      {error ? (
        <Text variant="secondary" tone="destructive">
          {error}
        </Text>
      ) : null}

      {segment === "contacts" ? (
        <View style={{ gap: 10 }}>
          <TextField
            size="compact"
            value={contactName}
            onChangeText={setContactName}
            placeholder="New contact name"
          />
          <Pressable
            disabled={busy || !contactName.trim()}
            onPress={() => {
              void (async () => {
                setBusy(true);
                setError(null);
                try {
                  await createFinanceContact({ name: contactName.trim() });
                  setContactName("");
                  await invalidateFinanceQueries(client);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : "Could not create contact.",
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 10,
              paddingVertical: 10,
              alignItems: "center",
            }}
          >
            <Text variant="body" weight="medium">
              Add contact
            </Text>
          </Pressable>
          {contacts.map((c) => (
            <View
              key={c.id}
              style={{
                borderWidth: 1,
                borderColor,
                borderRadius: 10,
                padding: 12,
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text variant="body" weight="medium">
                  {c.name}
                </Text>
                <Text variant="caption" tone="muted">
                  {c.kind}
                </Text>
              </View>
              <Pressable
                disabled={busy}
                onPress={() => {
                  void (async () => {
                    setBusy(true);
                    try {
                      await deleteFinanceContact(c.id);
                      await invalidateFinanceQueries(client);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Could not delete contact.");
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                <Text variant="caption" tone="muted">
                  Delete
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {segment === "merchants" ? (
        <View style={{ gap: 10 }}>
          <Text variant="caption" tone="muted">
            {editingMerchantId ? "Edit merchant" : "New merchant"}
          </Text>
          <TextField
            size="compact"
            value={merchantName}
            onChangeText={setMerchantName}
            placeholder="Merchant name"
          />
          <TextField
            size="compact"
            value={merchantKeys}
            onChangeText={setMerchantKeys}
            placeholder="Match keys (comma-separated)"
          />
          <Text variant="caption" tone="muted">
            Default Who
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                onPress={() => setMerchantContactId("")}
              >
                <Text variant="caption">None</Text>
              </Pressable>
              {contacts.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setMerchantContactId(c.id)}
                >
                  <Text variant="caption">{c.name}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <Text variant="caption" tone="muted">
            Default What
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                onPress={() => setMerchantCategoryId("")}
              >
                <Text variant="caption">None</Text>
              </Pressable>
              {categories.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setMerchantCategoryId(c.id)}
                >
                  <Text variant="caption">
                    {c.groupName} · {c.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <Pressable
            disabled={busy || !merchantName.trim()}
            onPress={() => {
              void (async () => {
                setBusy(true);
                setError(null);
                try {
                  const keys = merchantKeys
                    .split(",")
                    .map((k) => k.trim())
                    .filter(Boolean);
                  if (editingMerchantId) {
                    await patchFinanceMerchant(editingMerchantId, {
                      name: merchantName.trim(),
                      keys,
                      defaultContactId: merchantContactId || null,
                      defaultCategoryId: merchantCategoryId || null,
                    });
                    setEditingMerchantId(null);
                  } else {
                    await createFinanceMerchant({
                      name: merchantName.trim(),
                      keys,
                      defaultContactId: merchantContactId || null,
                      defaultCategoryId: merchantCategoryId || null,
                    });
                  }
                  setMerchantName("");
                  setMerchantKeys("");
                  setMerchantContactId("");
                  setMerchantCategoryId("");
                  await invalidateFinanceQueries(client);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : editingMerchantId
                        ? "Could not update merchant."
                        : "Could not create merchant.",
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 10,
              paddingVertical: 10,
              alignItems: "center",
            }}
          >
            <Text variant="body" weight="medium">
              {editingMerchantId ? "Save merchant" : "Add merchant"}
            </Text>
          </Pressable>
          {editingMerchantId ? (
            <Pressable
              onPress={() => {
                setEditingMerchantId(null);
                setMerchantName("");
                setMerchantKeys("");
                setMerchantContactId("");
                setMerchantCategoryId("");
              }}
            >
              <Text variant="caption" tone="muted">
                Cancel edit
              </Text>
            </Pressable>
          ) : null}
          {merchants.map((m) => (
            <View
              key={m.id}
              style={{
                borderWidth: 1,
                borderColor,
                borderRadius: 10,
                padding: 12,
                gap: 6,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 10,
                  }}
                >
                  <MerchantMark
                    domain={m.domain}
                    categorySlug={m.defaultCategory?.slug}
                  />
                  <Text variant="body" weight="medium" style={{ flex: 1 }}>
                    {m.name}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", gap: 12 }}>
                  <Pressable
                    disabled={busy}
                    onPress={() => {
                      setEditingMerchantId(m.id);
                      setMerchantName(m.name);
                      setMerchantKeys(m.keys.map((k) => k.key).join(", "));
                      setMerchantContactId(m.defaultContactId ?? "");
                      setMerchantCategoryId(m.defaultCategoryId ?? "");
                    }}
                  >
                    <Text variant="caption" weight="medium">
                      Edit
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={busy}
                    onPress={() => {
                      void (async () => {
                        setBusy(true);
                        try {
                          await deleteFinanceMerchant(m.id);
                          if (editingMerchantId === m.id) {
                            setEditingMerchantId(null);
                            setMerchantName("");
                            setMerchantKeys("");
                            setMerchantContactId("");
                            setMerchantCategoryId("");
                          }
                          await invalidateFinanceQueries(client);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "Could not delete merchant.");
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    <Text variant="caption" tone="muted">
                      Delete
                    </Text>
                  </Pressable>
                </View>
              </View>
              <Text variant="caption" tone="muted">
                Who {m.defaultContact?.name ?? "—"} · What{" "}
                {m.defaultCategory?.name ?? "—"}
              </Text>
              <Text variant="caption" tone="muted">
                Keys:{" "}
                {m.keys.length ? m.keys.map((k) => k.key).join(", ") : "none"}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {segment === "rules" ? (
        <View style={{ gap: 10 }}>
          <TextField
            size="compact"
            value={ruleName}
            onChangeText={setRuleName}
            placeholder="Rule name"
          />
          <TextField
            size="compact"
            value={rulePattern}
            onChangeText={setRulePattern}
            placeholder="Memo text"
          />
          <FinanceTargetPicker label="Match" value={matchType} onChange={(value) => setMatchType(value || "contains")}
            options={[{ id: "starts_with", name: "Starts with" }, { id: "exact", name: "Exact" }]}
            emptyLabel="Contains" />
          <Text variant="secondary">Choose at least one change. Only untouched, posted inbox entries are eligible.</Text>
          <FinanceTargetPicker label="Category" value={categoryId} onChange={setCategoryId}
            options={categories.filter((c) => c.slug !== "uncategorized")} />
          <FinanceTargetPicker label="Contact" value={contactId} onChange={setContactId} options={contacts} />
          <FinanceTargetPicker label="Merchant" value={merchantId} onChange={setMerchantId} options={merchants} />
          <TextField size="compact" value={why} onChangeText={setWhy} placeholder="Why (optional)" />
          {offline || pending ? <Text variant="secondary">New rules are saved disabled until you enable them. Reconnect to preview matches.</Text> : null}
          {currentPreview ? (
            <View className="rounded-xl border border-border p-3" style={{ gap: 6 }}>
              <Text weight="medium">{currentPreview.count} matches in {currentPreview.checked} eligible entries</Text>
              <Text variant="detail">
                {[
                  categoryId && `Category: ${categories.find((c) => c.id === categoryId)?.name}`,
                  contactId && `Contact: ${contacts.find((c) => c.id === contactId)?.name}`,
                  merchantId && `Merchant: ${merchants.find((m) => m.id === merchantId)?.name}`,
                  draft.why && `Why: ${draft.why}`,
                ].filter(Boolean).join(" · ")}
              </Text>
              <Text variant="secondary">
                Preview checks up to 500 recent inbox entries. {currentPreview.shadowed} matched an earlier rule.
                Saving enables this rule for future classification passes.
              </Text>
              {currentPreview.examples.map((example) => (
                <Text key={example.id} variant="secondary" tone="default">
                  {example.date} · {example.accountName} · {example.memo} · {example.currency} {example.amount.toFixed(2)}
                </Text>
              ))}
            </View>
          ) : null}
          <Pressable
            disabled={busy || unavailable || !canPreview}
            onPress={() => {
              void (async () => {
                setBusy(true);
                setError(null);
                try {
                  if (!currentPreview && !offline && !pending) {
                    setPreview({ key: previewKey, data: await previewRule(draft) });
                    return;
                  }
                  await createFinanceBankRule({ ...draft, enabled: !offline && !pending });
                  setPreview(null);
                  setRuleName("");
                  setRulePattern("");
                  setMatchType("contains");
                  setMerchantId("");
                  setContactId("");
                  setCategoryId("");
                  setWhy("");
                  await invalidateFinanceQueries(client);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : "Could not create rule.",
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 10,
              paddingVertical: 10,
              alignItems: "center",
            }}
          >
            <Text variant="body" weight="medium">
              {busy ? "Working…" : offline || pending ? "Save disabled rule" : currentPreview ? "Save and enable rule" : "Preview rule"}
            </Text>
          </Pressable>
          {rules.map((r, idx) => (
            <View
              key={r.id}
              style={{
                borderWidth: 1,
                borderColor,
                borderRadius: 10,
                padding: 12,
                gap: 8,
              }}
            >
              <Text variant="body" weight="medium">
                {r.name}
                {!r.enabled ? " (off)" : ""}
              </Text>
              <Text variant="caption" tone="muted">
                {r.matchType} “{r.pattern}” → {[
                  r.contact && `Contact: ${r.contact.name}`, r.category && `Category: ${r.category.name}`,
                  r.merchant && `Merchant: ${r.merchant.name}`, r.why && `Why: ${r.why}`,
                ].filter(Boolean).join(" · ") || "No targets"}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                <Pressable
                  disabled={unavailable || busy || idx === 0}
                  onPress={() => {
                    const ids = rules.map((x) => x.id);
                    const i = ids.indexOf(r.id);
                    if (i <= 0) return;
                    [ids[i - 1], ids[i]] = [ids[i]!, ids[i - 1]!];
                    void updateRule(() => reorderFinanceBankRules(ids));
                  }}
                >
                  <Text variant="caption">Up</Text>
                </Pressable>
                <Pressable
                  disabled={unavailable || busy || idx === rules.length - 1}
                  onPress={() => {
                    const ids = rules.map((x) => x.id);
                    const i = ids.indexOf(r.id);
                    if (i < 0 || i >= ids.length - 1) return;
                    [ids[i], ids[i + 1]] = [ids[i + 1]!, ids[i]!];
                    void updateRule(() => reorderFinanceBankRules(ids));
                  }}
                >
                  <Text variant="caption">Down</Text>
                </Pressable>
                <Pressable
                  disabled={busy || unavailable}
                  onPress={() => void updateRule(() => patchFinanceBankRule(r.id, { enabled: !r.enabled }))}
                >
                  <Text variant="caption">
                    {r.enabled ? "Disable" : "Enable"}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={busy || unavailable}
                  onPress={() => void updateRule(() => deleteFinanceBankRule(r.id))}
                >
                  <Text variant="caption" tone="muted">
                    Delete
                  </Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
