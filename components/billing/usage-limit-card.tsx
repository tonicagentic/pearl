"use client";

import { useEveEvents } from "@assistant-ui/eve";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  billingBlocksSend,
  billingStopMessage,
} from "@/lib/billing/send-access";
import {
  usageLimitPrompt,
  type UsageLimitPrompt,
  type UsageLimitStatus,
} from "@/lib/billing/usage-limit-prompt";

type PendingAction =
  | "upgrade"
  | "extended"
  | `cap:${number}`
  | `pack:${string}`
  | null;

function settlementKey(
  events: readonly { readonly type?: string; readonly data?: { readonly turnId?: string } }[],
): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type !== "turn.settled") continue;
    return event.data?.turnId ?? `settled-${index}`;
  }
  return "";
}

export function useWebUsageLimit() {
  const events = useEveEvents() as readonly {
    readonly type?: string;
    readonly data?: { readonly turnId?: string };
  }[];
  const settledId = useMemo(() => settlementKey(events), [events]);
  const [status, setStatus] = useState<UsageLimitStatus | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/billing/status");
      if (response.status === 401 || response.status === 404) {
        setStatus(null);
        return;
      }
      if (!response.ok) return;
      setStatus((await response.json()) as UsageLimitStatus);
    } catch {
      // Keep the last status so a blip does not hide a real cap.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, settledId]);

  const prompt = useMemo(() => usageLimitPrompt(status, "web"), [status]);
  const sendBlocked = billingBlocksSend(status);
  const stopMessage = billingStopMessage(status);

  const upgrade = useCallback(async () => {
    if (pending) return;
    setPending("upgrade");
    setError(null);
    try {
      const response = await fetch("/api/billing/checkout", { method: "POST" });
      const body = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !body.url) {
        setError(body.error ?? "Could not start checkout.");
        setPending(null);
        return;
      }
      window.location.assign(body.url);
    } catch {
      setError("Could not start checkout.");
      setPending(null);
    }
  }, [pending]);

  const enableExtended = useCallback(async () => {
    if (pending) return;
    setPending("extended");
    setError(null);
    try {
      const response = await fetch("/api/billing/extended-usage", { method: "POST" });
      const body = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !body.url) {
        setError(body.error ?? "Could not start extended usage billing.");
        setPending(null);
        return;
      }
      window.location.assign(body.url);
    } catch {
      setError("Could not start extended usage billing.");
      setPending(null);
    }
  }, [pending]);

  const buyPack = useCallback(async (lookupKey: string) => {
    if (pending) return;
    setPending(`pack:${lookupKey}`);
    setError(null);
    try {
      const response = await fetch("/api/billing/packs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lookupKey }),
      });
      const body = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !body.url) {
        setError(body.error ?? "Could not start pack checkout.");
        setPending(null);
        return;
      }
      window.location.assign(body.url);
    } catch {
      setError("Could not start pack checkout.");
      setPending(null);
    }
  }, [pending]);

  const raise = useCallback(async (nextCapCents: number) => {
    if (pending) return;
    setPending(`cap:${nextCapCents}`);
    setError(null);
    try {
      const response = await fetch("/api/billing/cap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ usageCapCents: nextCapCents }),
      });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(body?.error ?? "Could not update spend cap.");
        setPending(null);
        return;
      }
      await load();
      setPending(null);
    } catch {
      setError("Could not update spend cap.");
      setPending(null);
    }
  }, [load, pending]);

  return {
    prompt,
    status,
    sendBlocked,
    stopMessage,
    pending,
    error,
    upgrade,
    enableExtended,
    raise,
    buyPack,
  };
}

export function BillingStopNotice({
  message,
}: {
  readonly message: string;
}) {
  return (
    <div
      data-slot="billing-stop-notice"
      role="status"
      className="border-border/70 bg-card overflow-hidden rounded-2xl border px-3.5 py-3 shadow-sm"
    >
      <p className="text-foreground text-sm font-medium">{message}</p>
      <div className="mt-3">
        <Button asChild size="sm" variant="ghost" className="h-9 rounded-full px-4">
          <Link href="/billing">View billing</Link>
        </Button>
      </div>
    </div>
  );
}

export function UsageLimitCard({
  prompt,
  pending,
  error,
  onUpgrade,
  onRaiseCap,
  onEnableExtended,
  onBuyPack,
}: {
  readonly prompt: UsageLimitPrompt;
  readonly pending: PendingAction;
  readonly error: string | null;
  readonly onUpgrade: () => void;
  readonly onRaiseCap: (nextCapCents: number) => void;
  readonly onEnableExtended: () => void;
  readonly onBuyPack: (lookupKey: string) => void;
}) {
  const busy = pending != null;

  return (
    <div
      data-slot="usage-limit-card"
      role="status"
      className="border-border/70 bg-card overflow-hidden rounded-2xl border px-3.5 py-3 shadow-sm"
    >
      <p className="text-foreground text-sm font-medium">{prompt.title}</p>
      <p className="text-muted-foreground mt-1 text-sm leading-snug">{prompt.detail}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {prompt.kind === "upgrade" ? (
          <Button
            type="button"
            size="sm"
            className="h-9 rounded-full px-4"
            disabled={busy}
            onClick={onUpgrade}
          >
            {pending === "upgrade" ? "Opening…" : prompt.actionLabel}
          </Button>
        ) : null}
        {prompt.kind === "raise-cap"
          ? prompt.increments.map((increment) => (
              <Button
                key={increment.nextCapCents}
                type="button"
                size="sm"
                className="h-9 rounded-full px-4"
                disabled={busy}
                onClick={() => onRaiseCap(increment.nextCapCents)}
              >
                {pending === `cap:${increment.nextCapCents}` ? "Saving…" : increment.label}
              </Button>
            ))
          : null}
        {(prompt.kind === "raise-cap" ||
          prompt.kind === "apple-packs" ||
          prompt.kind === "stripe-packs")
          ? prompt.packs.map((pack) => (
              <Button
                key={pack.lookupKey}
                type="button"
                size="sm"
                variant={prompt.kind === "raise-cap" ? "outline" : "default"}
                className="h-9 rounded-full px-4"
                disabled={busy}
                onClick={() => onBuyPack(pack.lookupKey)}
              >
                {pending === `pack:${pack.lookupKey}` ? "Opening…" : pack.label}
              </Button>
            ))
          : null}
        {prompt.kind === "extended-usage" ||
        (prompt.kind === "stripe-packs" && prompt.offerExtendedUsage) ? (
          <Button
            type="button"
            size="sm"
            className="h-9 rounded-full px-4"
            disabled={busy}
            onClick={onEnableExtended}
          >
            {pending === "extended"
              ? "Opening…"
              : prompt.kind === "extended-usage"
                ? prompt.actionLabel
                : (prompt.actionLabel ?? "Enable automatic usage billing")}
          </Button>
        ) : null}
        {prompt.kind === "raise-cap" ? (
          <Button asChild size="sm" variant="ghost" className="h-9 rounded-full px-4">
            <Link href={prompt.settingsHref}>Settings</Link>
          </Button>
        ) : null}
      </div>
      {error ? (
        <p className="text-destructive mt-2 text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
