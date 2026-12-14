"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { XIcon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "pearl.firstRunOnboarding.dismissed";

const FIRST_REQUESTS = [
  "Triage my inbox",
  "Build a daily habit panel on my Feed",
  "Plan a goal",
] as const;

type Step = 1 | 2 | 3;

/**
 * Calm 3-step first-run onboarding for new accounts.
 * Dismissible; persisted in localStorage so it never nags returning users.
 */
export function FirstRunFlow({
  enabled,
}: {
  /** True when the account looks brand-new (zero chats, empty profile). */
  readonly enabled: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [preference, setPreference] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    try {
      if (localStorage.getItem(STORAGE_KEY) === "1") return;
    } catch {
      // ignore
    }
    setOpen(true);
  }, [enabled]);

  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // ignore
    }
    setOpen(false);
  }, []);

  const finishWithPrompt = useCallback(
    (prompt: string) => {
      dismiss();
      router.push(`/?q=${encodeURIComponent(prompt)}`);
    },
    [dismiss, router],
  );

  const continueFromProfile = useCallback(async () => {
    setSaveError(null);
    const displayName = name.trim();
    const primaryResidence = city.trim();
    const planPreferences = preference.trim();
    if (!displayName && !primaryResidence && !planPreferences) {
      setStep(2);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          displayName: displayName || undefined,
          primaryResidence: primaryResidence || undefined,
          planPreferences: planPreferences || undefined,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error || "Could not save profile.");
      }
      setStep(2);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Could not save profile.",
      );
    } finally {
      setSaving(false);
    }
  }, [city, name, preference]);

  if (!open) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-4 sm:p-6">
      <div
        className={cn(
          "pointer-events-auto w-full max-w-lg rounded-2xl border bg-background/95 p-5 shadow-lg backdrop-blur",
        )}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Step {step} of 3
            </p>
            <h2 className="mt-1 text-lg font-medium tracking-tight">
              {step === 1
                ? "A little about you"
                : step === 2
                  ? "Connect everyday services"
                  : "Your first request"}
            </h2>
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Dismiss onboarding"
            onClick={dismiss}
          >
            <XIcon className="size-4" />
          </Button>
        </div>

        {step === 1 ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Optional — Pearl saves this to Profile and Memory.
            </p>
            <input
              className="h-9 rounded-md border bg-transparent px-3 text-sm"
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={saving}
            />
            <input
              className="h-9 rounded-md border bg-transparent px-3 text-sm"
              placeholder="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={saving}
            />
            <input
              className="h-9 rounded-md border bg-transparent px-3 text-sm"
              placeholder="One preference (e.g. short answers)"
              value={preference}
              onChange={(e) => setPreference(e.target.value)}
              disabled={saving}
            />
            {saveError ? (
              <p className="text-sm text-destructive">{saveError}</p>
            ) : null}
            <div className="mt-1 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={dismiss}>
                Skip
              </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={() => void continueFromProfile()}
              >
                {saving ? "Saving…" : "Continue"}
              </Button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Connect what you use day to day. You can do this later in Settings.
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["Gmail", "/settings/connections/gmail"],
                  ["Calendar", "/settings/connections/calendar"],
                  ["Plaid", "/finances/connections"],
                  ["Slack", "/settings/connections/slack"],
                  ["Outlook", "/settings/connections/outlook"],
                ] as const
              ).map(([label, href]) => (
                <Button
                  key={label}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => router.push(href)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <div className="mt-1 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setStep(3)}>
                Skip
              </Button>
              <Button type="button" onClick={() => setStep(3)}>
                Continue
              </Button>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Pick a first request, or type your own in chat after dismissing.
            </p>
            <div className="flex flex-col gap-2">
              {FIRST_REQUESTS.map((prompt) => (
                <Button
                  key={prompt}
                  type="button"
                  variant="secondary"
                  className="justify-start"
                  onClick={() => finishWithPrompt(prompt)}
                >
                  {prompt}
                </Button>
              ))}
            </div>
            <div className="mt-1 flex justify-end">
              <Button type="button" variant="ghost" onClick={dismiss}>
                I&apos;ll explore
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
