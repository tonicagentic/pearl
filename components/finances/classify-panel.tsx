"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  createBankRule,
  createContact,
  createMerchant,
  deleteBankRule,
  deleteContact,
  deleteMerchant,
  fetchBankRules,
  fetchCategories,
  fetchContacts,
  fetchMerchants,
  patchBankRule,
  patchContact,
  patchMerchant,
  reorderBankRules,
  type FinanceBankRule,
  type FinanceContact,
  type FinanceMerchant,
} from "@/components/finances/api";
import { MerchantMark } from "@/components/finances/merchant-mark";

export type ClassifySegment = "merchants" | "contacts" | "rules";

export function ClassifyPanel({
  initialSegment = "merchants",
}: {
  readonly initialSegment?: ClassifySegment;
} = {}) {
  const [segment, setSegment] = useState<ClassifySegment>(initialSegment);
  const [contacts, setContacts] = useState<FinanceContact[]>([]);
  const [merchants, setMerchants] = useState<FinanceMerchant[]>([]);
  const [rules, setRules] = useState<FinanceBankRule[]>([]);
  const [categories, setCategories] = useState<
    Array<{ id: string; name: string; groupName: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [contactName, setContactName] = useState("");
  const [contactKind, setContactKind] = useState<"org" | "person">("org");
  const [merchantName, setMerchantName] = useState("");
  const [merchantKeys, setMerchantKeys] = useState("");
  const [merchantContactId, setMerchantContactId] = useState("");
  const [merchantCategoryId, setMerchantCategoryId] = useState("");
  const [editingMerchantId, setEditingMerchantId] = useState<string | null>(
    null,
  );
  const [ruleName, setRuleName] = useState("");
  const [rulePattern, setRulePattern] = useState("");
  const [ruleMatchType, setRuleMatchType] = useState("contains");
  const [ruleContactId, setRuleContactId] = useState("");
  const [ruleCategoryId, setRuleCategoryId] = useState("");
  const [ruleMerchantId, setRuleMerchantId] = useState("");
  const [ruleWhy, setRuleWhy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, m, r, cats] = await Promise.all([
        fetchContacts(),
        fetchMerchants(),
        fetchBankRules(),
        fetchCategories(),
      ]);
      setContacts(c.contacts);
      setMerchants(m.merchants);
      setRules(r.rules);
      setCategories(
        cats.groups.flatMap((g) =>
          g.categories.map((cat) => ({
            id: cat.id,
            name: cat.name,
            groupName: g.name,
          })),
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load classify data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const orderedRules = useMemo(
    () => [...rules].sort((a, b) => a.sortOrder - b.sortOrder),
    [rules],
  );

  const segments: { key: ClassifySegment; label: string }[] = [
    { key: "merchants", label: "Merchants" },
    { key: "contacts", label: "Contacts" },
    { key: "rules", label: "Rules" },
  ];

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading classify…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-lg font-semibold">Classify</h1>
        <p className="text-sm text-muted-foreground">
          Who (contact), What (category), optional Why — merchants and bank rules
          drive auto-classification.
        </p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {segments.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSegment(s.key)}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
              segment === s.key
                ? "border-border/50 bg-muted text-foreground"
                : "border-transparent text-muted-foreground"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {error ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {segment === "contacts" ? (
        <div className="flex flex-col gap-4">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void (async () => {
                setBusy(true);
                setError(null);
                try {
                  const res = await createContact({
                    name: contactName,
                    kind: contactKind,
                  });
                  setContacts(res.contacts);
                  setContactName("");
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : "Could not create contact.",
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Name
              <input
                className="h-9 rounded-md border bg-background px-3 text-sm text-foreground"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Kind
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm text-foreground"
                value={contactKind}
                onChange={(e) =>
                  setContactKind(e.target.value === "person" ? "person" : "org")
                }
              >
                <option value="org">Org</option>
                <option value="person">Person</option>
              </select>
            </label>
            <Button type="submit" disabled={busy || !contactName.trim()}>
              Add contact
            </Button>
          </form>
          <ul className="divide-y rounded-lg border bg-card">
            {contacts.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div>
                  <div className="text-sm font-medium">{c.name}</div>
                  <div className="text-xs text-muted-foreground">{c.kind}</div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      const name = window.prompt("Rename contact", c.name);
                      if (!name?.trim()) return;
                      void (async () => {
                        setBusy(true);
                        try {
                          const res = await patchContact(c.id, {
                            name: name.trim(),
                          });
                          setContacts(res.contacts);
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : "Could not update contact.",
                          );
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Rename
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        try {
                          const res = await deleteContact(c.id);
                          setContacts(res.contacts);
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : "Could not delete contact.",
                          );
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
            {contacts.length === 0 ? (
              <li className="px-3 py-4 text-sm text-muted-foreground">
                No contacts yet.
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {segment === "merchants" ? (
        <div className="flex flex-col gap-4">
          <form
            className="flex flex-col gap-2 rounded-lg border bg-card p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void (async () => {
                setBusy(true);
                setError(null);
                try {
                  const keys = merchantKeys
                    .split(",")
                    .map((k) => k.trim())
                    .filter(Boolean);
                  if (editingMerchantId) {
                    const res = await patchMerchant(editingMerchantId, {
                      name: merchantName.trim(),
                      defaultContactId: merchantContactId || null,
                      defaultCategoryId: merchantCategoryId || null,
                      keys,
                    });
                    setMerchants(res.merchants);
                    setEditingMerchantId(null);
                  } else {
                    const res = await createMerchant({
                      name: merchantName,
                      defaultContactId: merchantContactId || null,
                      defaultCategoryId: merchantCategoryId || null,
                      keys,
                    });
                    setMerchants(res.merchants);
                  }
                  setMerchantName("");
                  setMerchantKeys("");
                  setMerchantContactId("");
                  setMerchantCategoryId("");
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
          >
            <div className="text-sm font-medium">
              {editingMerchantId ? "Edit merchant" : "New merchant"}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                className="h-9 min-w-[10rem] flex-1 rounded-md border bg-background px-3 text-sm"
                placeholder="Name"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                required
              />
              <input
                className="h-9 min-w-[12rem] flex-1 rounded-md border bg-background px-3 text-sm"
                placeholder="Match keys (comma-separated memos)"
                value={merchantKeys}
                onChange={(e) => setMerchantKeys(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={merchantContactId}
                onChange={(e) => setMerchantContactId(e.target.value)}
              >
                <option value="">Default contact (Who)</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={merchantCategoryId}
                onChange={(e) => setMerchantCategoryId(e.target.value)}
              >
                <option value="">Default category (What)</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.groupName} · {c.name}
                  </option>
                ))}
              </select>
              <Button type="submit" disabled={busy || !merchantName.trim()}>
                {editingMerchantId ? "Save merchant" : "Add merchant"}
              </Button>
              {editingMerchantId ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setEditingMerchantId(null);
                    setMerchantName("");
                    setMerchantKeys("");
                    setMerchantContactId("");
                    setMerchantCategoryId("");
                  }}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
          <ul className="divide-y rounded-lg border bg-card">
            {merchants.map((m) => (
              <li key={m.id} className="flex flex-col gap-2 px-3 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <MerchantMark
                      domain={m.domain}
                      categorySlug={m.defaultCategory?.slug}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{m.name}</div>
                      <div className="text-xs text-muted-foreground">
                        Who: {m.defaultContact?.name ?? "—"} · What:{" "}
                        {m.defaultCategory?.name ?? "—"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Keys:{" "}
                        {m.keys.length
                          ? m.keys.map((k) => k.key).join(", ")
                          : "none"}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setEditingMerchantId(m.id);
                        setMerchantName(m.name);
                        setMerchantKeys(m.keys.map((k) => k.key).join(", "));
                        setMerchantContactId(m.defaultContactId ?? "");
                        setMerchantCategoryId(m.defaultCategoryId ?? "");
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        void (async () => {
                          setBusy(true);
                          try {
                            const res = await deleteMerchant(m.id);
                            setMerchants(res.merchants);
                            if (editingMerchantId === m.id) {
                              setEditingMerchantId(null);
                              setMerchantName("");
                              setMerchantKeys("");
                              setMerchantContactId("");
                              setMerchantCategoryId("");
                            }
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : "Could not delete merchant.",
                            );
                          } finally {
                            setBusy(false);
                          }
                        })();
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </li>
            ))}
            {merchants.length === 0 ? (
              <li className="px-3 py-4 text-sm text-muted-foreground">
                No merchants yet.
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {segment === "rules" ? (
        <div className="flex flex-col gap-4">
          <form
            className="flex flex-col gap-2 rounded-lg border bg-card p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void (async () => {
                setBusy(true);
                setError(null);
                try {
                  const res = await createBankRule({
                    name: ruleName,
                    pattern: rulePattern,
                    matchType: ruleMatchType,
                    contactId: ruleContactId || null,
                    categoryId: ruleCategoryId || null,
                    merchantId: ruleMerchantId || null,
                    why: ruleWhy || null,
                  });
                  setRules(res.rules);
                  setRuleName("");
                  setRulePattern("");
                  setRuleWhy("");
                  setRuleContactId("");
                  setRuleCategoryId("");
                  setRuleMerchantId("");
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : "Could not create rule.",
                  );
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            <div className="text-sm font-medium">New bank rule</div>
            <div className="flex flex-wrap gap-2">
              <input
                className="h-9 min-w-[8rem] flex-1 rounded-md border bg-background px-3 text-sm"
                placeholder="Name"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                required
              />
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={ruleMatchType}
                onChange={(e) => setRuleMatchType(e.target.value)}
              >
                <option value="contains">Contains</option>
                <option value="starts_with">Starts with</option>
                <option value="exact">Exact</option>
              </select>
              <input
                className="h-9 min-w-[10rem] flex-1 rounded-md border bg-background px-3 text-sm"
                placeholder="Memo pattern"
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={ruleContactId}
                onChange={(e) => setRuleContactId(e.target.value)}
              >
                <option value="">Who (contact)</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={ruleCategoryId}
                onChange={(e) => setRuleCategoryId(e.target.value)}
              >
                <option value="">What (category)</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.groupName} · {c.name}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={ruleMerchantId}
                onChange={(e) => setRuleMerchantId(e.target.value)}
              >
                <option value="">Merchant</option>
                {merchants.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                className="h-9 min-w-[8rem] flex-1 rounded-md border bg-background px-3 text-sm"
                placeholder="Why (optional)"
                value={ruleWhy}
                onChange={(e) => setRuleWhy(e.target.value)}
              />
              <Button
                type="submit"
                disabled={busy || !ruleName.trim() || !rulePattern.trim()}
              >
                Add rule
              </Button>
            </div>
          </form>
          <ul className="divide-y rounded-lg border bg-card">
            {orderedRules.map((r, idx) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">
                    {r.name}
                    {!r.enabled ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        (off)
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {r.matchType} “{r.pattern}” → Who{" "}
                    {r.contact?.name ?? "—"} · What {r.category?.name ?? "—"}
                    {r.why ? ` · Why ${r.why}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={busy || idx === 0}
                    onClick={() => {
                      const ids = orderedRules.map((x) => x.id);
                      const i = ids.indexOf(r.id);
                      if (i <= 0) return;
                      [ids[i - 1], ids[i]] = [ids[i]!, ids[i - 1]!];
                      void (async () => {
                        setBusy(true);
                        try {
                          const res = await reorderBankRules(ids);
                          setRules(res.rules);
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Up
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={busy || idx === orderedRules.length - 1}
                    onClick={() => {
                      const ids = orderedRules.map((x) => x.id);
                      const i = ids.indexOf(r.id);
                      if (i < 0 || i >= ids.length - 1) return;
                      [ids[i], ids[i + 1]] = [ids[i + 1]!, ids[i]!];
                      void (async () => {
                        setBusy(true);
                        try {
                          const res = await reorderBankRules(ids);
                          setRules(res.rules);
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Down
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        try {
                          const res = await patchBankRule(r.id, {
                            enabled: !r.enabled,
                          });
                          setRules(res.rules);
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    {r.enabled ? "Disable" : "Enable"}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        try {
                          const res = await deleteBankRule(r.id);
                          setRules(res.rules);
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
            {orderedRules.length === 0 ? (
              <li className="px-3 py-4 text-sm text-muted-foreground">
                No bank rules yet.
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
