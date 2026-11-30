import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import { MerchantMark } from "@/components/finances/merchant-mark";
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

  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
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
    (rulesQuery.isPending && !rulesQuery.data);

  const showError =
    showQueryErrorBanner(
      offline,
      contactsQuery.error ?? merchantsQuery.error ?? rulesQuery.error,
    ) && loading;

  const refreshAll = async () => {
    await Promise.all([
      contactsQuery.refetch(),
      merchantsQuery.refetch(),
      rulesQuery.refetch(),
    ]);
  };

  if (loading) {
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

  if (showError) {
    return (
      <View style={{ padding: 16, backgroundColor }}>
        <Pressable onPress={() => void refreshAll()}>
          <Text variant="secondary" style={{ color: mutedColor }}>
            {queryErrorMessage(
              contactsQuery.error ?? merchantsQuery.error ?? rulesQuery.error,
              "Failed to load classify data.",
            )}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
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
            style={{
              borderWidth: 1,
              borderColor: segment === key ? borderColor : "transparent",
              backgroundColor: segment === key ? undefined : undefined,
              borderRadius: 999,
              paddingHorizontal: 12,
              paddingVertical: 6,
            }}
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
          <TextInput
            value={contactName}
            onChangeText={setContactName}
            placeholder="New contact name"
            placeholderTextColor={mutedColor}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              color: foregroundColor,
            }}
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
                  await contactsQuery.refetch();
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
                      await contactsQuery.refetch();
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
          <TextInput
            value={merchantName}
            onChangeText={setMerchantName}
            placeholder="Merchant name"
            placeholderTextColor={mutedColor}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              color: foregroundColor,
            }}
          />
          <TextInput
            value={merchantKeys}
            onChangeText={setMerchantKeys}
            placeholder="Match keys (comma-separated)"
            placeholderTextColor={mutedColor}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              color: foregroundColor,
            }}
          />
          <Text variant="caption" tone="muted">
            Default Who
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                onPress={() => setMerchantContactId("")}
                style={{
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 999,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  opacity: merchantContactId ? 0.7 : 1,
                }}
              >
                <Text variant="caption">None</Text>
              </Pressable>
              {contacts.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setMerchantContactId(c.id)}
                  style={{
                    borderWidth: 1,
                    borderColor,
                    borderRadius: 999,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    opacity: merchantContactId === c.id ? 1 : 0.7,
                  }}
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
                style={{
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 999,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  opacity: merchantCategoryId ? 0.7 : 1,
                }}
              >
                <Text variant="caption">None</Text>
              </Pressable>
              {categories.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setMerchantCategoryId(c.id)}
                  style={{
                    borderWidth: 1,
                    borderColor,
                    borderRadius: 999,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    opacity: merchantCategoryId === c.id ? 1 : 0.7,
                  }}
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
                  await merchantsQuery.refetch();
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
                          await merchantsQuery.refetch();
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
          <TextInput
            value={ruleName}
            onChangeText={setRuleName}
            placeholder="Rule name"
            placeholderTextColor={mutedColor}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              color: foregroundColor,
            }}
          />
          <TextInput
            value={rulePattern}
            onChangeText={setRulePattern}
            placeholder="Memo contains…"
            placeholderTextColor={mutedColor}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              color: foregroundColor,
            }}
          />
          <Pressable
            disabled={busy || !ruleName.trim() || !rulePattern.trim()}
            onPress={() => {
              void (async () => {
                setBusy(true);
                setError(null);
                try {
                  await createFinanceBankRule({
                    name: ruleName.trim(),
                    pattern: rulePattern.trim(),
                    matchType: "contains",
                    categoryId: categories[0]?.id ?? null,
                    contactId: contacts[0]?.id ?? null,
                  });
                  setRuleName("");
                  setRulePattern("");
                  await rulesQuery.refetch();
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
              Add rule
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
                {r.matchType} “{r.pattern}” → Who {r.contact?.name ?? "—"} · What{" "}
                {r.category?.name ?? "—"}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                <Pressable
                  disabled={busy || idx === 0}
                  onPress={() => {
                    const ids = rules.map((x) => x.id);
                    const i = ids.indexOf(r.id);
                    if (i <= 0) return;
                    [ids[i - 1], ids[i]] = [ids[i]!, ids[i - 1]!];
                    void (async () => {
                      setBusy(true);
                      try {
                        await reorderFinanceBankRules(ids);
                        await rulesQuery.refetch();
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                >
                  <Text variant="caption">Up</Text>
                </Pressable>
                <Pressable
                  disabled={busy || idx === rules.length - 1}
                  onPress={() => {
                    const ids = rules.map((x) => x.id);
                    const i = ids.indexOf(r.id);
                    if (i < 0 || i >= ids.length - 1) return;
                    [ids[i], ids[i + 1]] = [ids[i + 1]!, ids[i]!];
                    void (async () => {
                      setBusy(true);
                      try {
                        await reorderFinanceBankRules(ids);
                        await rulesQuery.refetch();
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                >
                  <Text variant="caption">Down</Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => {
                    void (async () => {
                      setBusy(true);
                      try {
                        await patchFinanceBankRule(r.id, {
                          enabled: !r.enabled,
                        });
                        await rulesQuery.refetch();
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                >
                  <Text variant="caption">
                    {r.enabled ? "Disable" : "Enable"}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => {
                    void (async () => {
                      setBusy(true);
                      try {
                        await deleteFinanceBankRule(r.id);
                        await rulesQuery.refetch();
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
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
