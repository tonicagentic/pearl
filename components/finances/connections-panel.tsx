"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlaidLink } from "react-plaid-link";
import { formatDistanceToNow } from "date-fns";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  bankFeedState,
  createEntity,
  createLinkToken,
  exchangePlaid,
  fetchAccounts,
  fetchEntities,
  isBankPending,
  removePlaidItem,
  sandboxLinkBank,
  syncPlaidItem,
  type ArchivedAccount,
  type BankFeed,
  type FinanceAccount,
  type FinanceEntity,
} from "@/components/finances/api";
import {
  formatFeedCheckedLabel, plaidLinkIssue, plaidRecoveryAction, resolveItemSyncedAt,
} from "@/lib/finance/plaid-freshness";

/** Mount per token: the Plaid hook can retain the previous instance's ready flag. */
function BankLink({
  options,
  onError,
}: {
  options: Parameters<typeof usePlaidLink>[0];
  onError: () => void;
}) {
  const { open, ready, error } = usePlaidLink(options);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    if (error) {
      onError();
    } else if (ready) {
      opened.current = true;
      open();
    }
  }, [ready, open, error, onError]);
  return null;
}

export function ConnectionsPanel({
  onReconcileAccount,
  onLinked,
  hideXero: _hideXero = true,
  hideHeader = false,
  heading,
  description,
}: {
  readonly onReconcileAccount?: (accountId: string) => void;
  /** Advance onboarding when the connection or its retry succeeds. */
  readonly onLinked?: () => void;
  /** @deprecated Xero removed from Finances connections; ignored. */
  readonly hideXero?: boolean;
  readonly hideHeader?: boolean;
  readonly heading?: string;
  readonly description?: string;
} = {}) {
  void _hideXero;
  const router = useRouter();
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [archived, setArchived] = useState<ArchivedAccount[]>([]);
  const [feeds, setFeeds] = useState<BankFeed[]>([]);
  const [entities, setEntities] = useState<FinanceEntity[]>([]);
  const [youId, setYouId] = useState<string | null>(null);
  const [entityId, setEntityId] = useState("");
  const [relinkAccountId, setRelinkAccountId] = useState("");
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [sandbox, setSandbox] = useState(false);
  const [reconnectItemId, setReconnectItemId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newEntityName, setNewEntityName] = useState("");

  const showAccounts = useCallback((acc: Awaited<ReturnType<typeof fetchAccounts>>) => {
    setAccounts(acc.accounts);
    setSandbox(acc.sandbox);
    setArchived(acc.archivedAccounts ?? []);
    setFeeds(acc.feeds);
  }, []);

  const reload = useCallback(async () => {
    const [acc, ent] = await Promise.all([fetchAccounts(), fetchEntities()]);
    showAccounts(acc);
    setEntities(ent.entities);
    setYouId(ent.youId);
    setEntityId((prev) => {
      if (prev && ent.entities.some((e) => e.id === prev)) return prev;
      const preferred =
        ent.entities.find((e) => e.id === ent.youId) ??
        ent.entities.find((e) => e.taxClass === "individual") ??
        ent.entities[0];
      return preferred?.id ?? "";
    });
  }, [showAccounts]);

  const pending = feeds.some(isBankPending);
  useEffect(() => {
    if (!pending || busy || loading) return;
    let cancelled = false;
    let attempts = 0;
    let timer: number;
    const check = async () => {
      if (!document.hidden) {
        try {
          const result = await fetchAccounts();
          if (!cancelled) showAccounts(result);
        } catch {
          if (!cancelled) setError("Could not check import progress. Retry sync.");
        }
      }
      if (!cancelled && ++attempts < 6) timer = window.setTimeout(check, 5000);
    };
    timer = window.setTimeout(check, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pending, busy, loading, showAccounts]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        await reload();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load connections.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const onSuccess = useCallback(
    async (
      publicToken: string | null,
      metadata: { institution?: { name?: string | null } | null },
    ) => {
      setLinkToken(null);
      if (!publicToken && !reconnectItemId) {
        setError("Plaid did not return a public token.");
        setBusy(null);
        return;
      }
      if (!entityId && !reconnectItemId) {
        setError("Create or select an entity before linking a bank.");
        setBusy(null);
        return;
      }
      setBusy("link");
      setError(null);
      try {
        const result = reconnectItemId
          ? await exchangePlaid({ plaidItemId: reconnectItemId })
          : await exchangePlaid({
              publicToken: publicToken!,
              entityId,
              institutionName: metadata.institution?.name ?? null,
              relinkAccountId: relinkAccountId || undefined,
            });
        setFeeds(result.feeds);
        setRelinkAccountId("");
        setReconnectItemId(null);
        await reload();
        const issue = plaidLinkIssue(result);
        if (issue) setError(issue);
        else onLinked?.();
      } catch (err) {
        // A lost exchange response can still leave a committed connection.
        await reload().catch(() => {});
        setError(err instanceof Error ? err.message : "Could not link bank.");
      } finally {
        setBusy(null);
      }
    },
    [entityId, reconnectItemId, relinkAccountId, reload, onLinked],
  );

  const startLink = useCallback(
    async (plaidItemId?: string) => {
      setBusy("token");
      setError(null);
      setNotice(null);
      try {
        const token = await createLinkToken(plaidItemId);
        setSandbox(Boolean(token.sandbox) || token.env === "sandbox");
        if (!token.linkToken) {
          throw new Error(token.error ?? "Could not start Plaid Link.");
        }
        setReconnectItemId(plaidItemId ?? null);
        setLinkToken(token.linkToken);
        setBusy("link");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not start Plaid Link.");
        setBusy(null);
        return;
      }
    },
    [],
  );

  const onSandboxLink = async () => {
    if (!entityId) {
      setError("Create or select an entity before linking a bank.");
      return;
    }
    setBusy("sandbox");
    setError(null);
    setNotice(null);
    try {
      const result = await sandboxLinkBank(entityId, relinkAccountId || undefined);
      setFeeds(result.feeds);
      setRelinkAccountId("");
      await reload();
      const issue = plaidLinkIssue(result);
      if (issue) setError(issue);
      else onLinked?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sandbox link failed.");
    } finally {
      setBusy(null);
    }
  };

  const onSync = async (id: string) => {
    setBusy(`sync:${id}`);
    setError(null);
    setNotice(null);
    try {
      const result = await syncPlaidItem(id);
      setFeeds(result.feeds);
      const issue = plaidLinkIssue({ itemId: id, feeds: result.feeds });
      if (issue) {
        setError(issue);
        return;
      }
      if (result.refreshSkipped) {
        setNotice("The bank couldn’t refresh on demand. Pearl checked the data already available.");
      }
      onLinked?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      // A failed sync can change the feed to retry or reconnect.
      await reload().catch(() => setError("Could not reload bank status. Showing last available data."));
      setBusy(null);
    }
  };

  const onRemove = async (id: string) => {
    if (!window.confirm("Disconnect this bank? Syncing will stop and its accounts will be archived. Transaction history and reports will be kept.")) {
      return;
    }
    setBusy(`remove:${id}`);
    setError(null);
    setNotice(null);
    try {
      const result = await removePlaidItem(id);
      await reload();
      if (!result.revoked) {
        setError("Archived in Pearl. Bank access revocation was not confirmed. Check connected apps at your bank.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect bank.");
    } finally {
      setBusy(null);
    }
  };

  const onCreateEntity = async () => {
    const name = newEntityName.trim();
    if (!name) return;
    setBusy("entity");
    setError(null);
    try {
      const result = await createEntity({ name, taxClass: "individual" });
      setEntities(result.entities);
      setYouId(result.youId);
      setEntityId(result.createdId);
      setNewEntityName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create entity.");
    } finally {
      setBusy(null);
    }
  };

  const entityLabel = useMemo(() => {
    const e = entities.find((row) => row.id === entityId);
    return e?.name ?? (youId ? "You" : "Entity");
  }, [entities, entityId, youId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading connections…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {linkToken ? (
        <BankLink
          key={linkToken}
          options={{
            token: linkToken,
            onSuccess,
            onExit: (err) => {
              setBusy(null);
              setLinkToken(null);
              setReconnectItemId(null);
              if (err) setError(err.display_message || "Bank connection interrupted. Try again.");
            },
          }}
          onError={() => {
            setError("Could not open Plaid Link. Try again.");
            setBusy(null);
            setLinkToken(null);
          }}
        />
      ) : null}
      {hideHeader ? null : (
        <header>
          <h1 className="text-lg font-semibold">
            {heading ?? "Connections"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {description ??
              "Link banks with Plaid for your Pearl Finances ledger."}
          </p>
        </header>
      )}

      {error ? (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
          <Button size="xs" variant="ghost" disabled={busy !== null} onClick={async () => {
            setBusy("reload");
            try {
              await reload();
              setError(null);
            } catch {
              setError("Could not load connections.");
            } finally {
              setBusy(null);
            }
          }}>
            {busy === "reload" ? "Reloading…" : "Reload connections"}
          </Button>
        </div>
      ) : notice ? <p role="status" className="text-sm text-muted-foreground">{notice}</p> : null}

      <section className="rounded-lg border bg-card p-4">
        <h2 className="text-sm font-medium">Entity for new links</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Bank accounts are filed under a legal entity ({entityLabel}).
        </p>
        {entities.length > 0 ? (
          <select
            className="mt-3 h-9 w-full max-w-sm rounded-md border bg-background px-3 text-sm"
            value={entityId}
            disabled={busy !== null}
            onChange={(e) => {
              setEntityId(e.target.value);
              setRelinkAccountId("");
            }}
          >
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} ({e.taxClass})
              </option>
            ))}
          </select>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              className="h-9 min-w-[12rem] flex-1 rounded-md border bg-background px-3 text-sm"
              placeholder="Your name"
              value={newEntityName}
              onChange={(e) => setNewEntityName(e.target.value)}
            />
            <Button
              size="sm"
              disabled={busy === "entity" || !newEntityName.trim()}
              onClick={() => void onCreateEntity()}
            >
              Create entity
            </Button>
          </div>
        )}
        {archived.some((a) => a.entityId === entityId) ? (
          <label className="mt-3 block text-sm">
            Restore archived history when linking
            <select
              className="mt-1 block h-9 w-full max-w-sm rounded-md border bg-background px-3 text-sm"
              disabled={busy !== null}
              value={relinkAccountId}
              onChange={(e) => setRelinkAccountId(e.target.value)}
            >
              <option value="">Automatic match</option>
              {archived.filter((a) => a.entityId === entityId).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
        ) : null}
      </section>

      <section className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium">Banks (Plaid)</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {sandbox
                ? "Sandbox mode — use First Platypus Bank or the one-click link."
                : "Connect a bank or credit card."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {sandbox ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={!entityId || busy !== null}
                onClick={() => void onSandboxLink()}
              >
                {busy === "sandbox" ? "Linking…" : "Add sandbox bank"}
              </Button>
            ) : null}
            <Button
              size="sm"
              disabled={!entityId || busy !== null}
              onClick={() => void startLink()}
            >
              Link bank
            </Button>
          </div>
        </div>

        {feeds.length === 0 && !error ? (
          <p className="mt-4 text-sm text-muted-foreground">No banks linked yet.</p>
        ) : (
          <ul className="mt-4 divide-y">
            {feeds.map((feed) => {
              const action = plaidRecoveryAction(feed);
              const state = bankFeedState(feed);
              return (
              <li
                key={feed.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <div className="text-sm font-medium">{feed.institutionName}</div>
                  <div className="text-xs text-muted-foreground">
                    {feed.accountCount} account{feed.accountCount === 1 ? "" : "s"} ·{" "}
                    {state}
                    {feed.newAccountsAvailable ? " · New accounts available" : null}
                    {feed.reviewCount ? ` · ${feed.reviewCount} import issues to review` : null}
                    {(() => {
                      const checked = formatFeedCheckedLabel(feed, (date) =>
                        formatDistanceToNow(date, { addSuffix: true }),
                      );
                      const imported = resolveItemSyncedAt(feed);
                      return ` · ${checked ? `Bank ${checked}` : "Bank check unknown"} · ${
                        imported ? `Pearl last imported ${formatDistanceToNow(imported, { addSuffix: true })}` : "No import recorded"
                      }`;
                    })()}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(action === "Reconnect" || feed.newAccountsAvailable) && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy !== null || state === "Importing"}
                      onClick={() => void startLink(feed.id)}
                    >
                      {action === "Reconnect" ? "Reconnect" : "Choose accounts"}
                    </Button>
                  )}
                  {action !== "Reconnect" && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void onSync(feed.id)}
                    >
                      {busy === `sync:${feed.id}` ? "Syncing…" : action}
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => void onRemove(feed.id)}
                  >
                    Disconnect
                  </Button>
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-lg border bg-card p-4">
        <h2 className="text-sm font-medium">Accounts</h2>
        {accounts.length === 0 && !error ? (
          <p className="mt-2 text-sm text-muted-foreground">No active accounts.</p>
        ) : (
          <ul className="mt-3 divide-y">
            {accounts.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <div className="text-sm font-medium">{a.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {a.institutionName ?? a.sourceLabel} · {a.entityName}
                    {a.unclearedCount > 0
                      ? ` · ${a.unclearedCount} to review`
                      : ""}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right text-sm tabular-nums">
                    <div>{a.balanceLabel}</div>
                  </div>
                  {a.unclearedCount > 0 ? (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => onReconcileAccount
                        ? onReconcileAccount(a.id)
                        : router.push(`/finances?tab=review&accountId=${encodeURIComponent(a.id)}`)}
                    >
                      Review
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {archived.length > 0 ? (
          <div className="mt-4 border-t pt-3 text-sm">
            <h3 className="font-medium">Archived accounts · history only</h3>
            {archived.map((a) => (
              <Link key={a.id} className="mt-2 block underline" href={`/finances?tab=accounts&accountId=${encodeURIComponent(a.id)}`}>
                {a.name} · {a.entityName}
              </Link>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
