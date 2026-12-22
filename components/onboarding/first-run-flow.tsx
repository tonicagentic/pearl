"use client";

import { useEffect, useMemo, useState } from "react";
import posthog from "posthog-js";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  ONBOARDING_FOCUS_OPTIONS,
  ONBOARDING_VERSION,
  type OnboardingFocusId,
} from "@/lib/onboarding/catalog";
import { useWebOnboarding } from "@/components/onboarding/onboarding-store";

/**
 * One optional activation question. Profile and connection setup stay
 * contextual so a new account reaches the composer without a setup gauntlet.
 */
export function FirstRunFlow({
  accountId,
  enabled,
}: {
  readonly accountId: string | null | undefined;
  readonly enabled: boolean;
}) {
  const { error, loading, refresh, save } = useWebOnboarding(accountId);
  const [selected, setSelected] = useState<readonly OnboardingFocusId[]>([]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  useEffect(() => {
    if (!enabled) return;
    posthog.capture("onboarding_started", {
      platform: "web",
      version: ONBOARDING_VERSION,
    });
  }, [enabled]);

  const toggle = (id: OnboardingFocusId) => {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((candidate) => candidate !== id)
        : [...current, id],
    );
  };

  const finish = async (skip: boolean) => {
    const focusIds = skip ? [] : selected;
    if (
      !(await save({
        status: "completed",
        focusIds,
        currentStep: "done",
        tourCompleted: false,
        upgradeOutcome: "continued_free",
      }))
    ) return;
    posthog.capture("onboarding_completed", {
      platform: "web",
      version: ONBOARDING_VERSION,
      focus_count: focusIds.length,
      upgrade_outcome: "continued_free",
    });
  };

  return (
    <Dialog open={enabled}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl"
        showCloseButton={false}
      >
        <DialogHeader className="items-center text-center sm:text-center">
          <DialogTitle className="text-2xl tracking-tight">
            What would you like help with?
          </DialogTitle>
          <DialogDescription className="max-w-md">
            Choose any that fit. Pearl will use them to make your first
            requests more useful.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          {ONBOARDING_FOCUS_OPTIONS.map((option) => {
            const active = selectedSet.has(option.id);
            return (
              <button
                key={option.id}
                aria-pressed={active}
                className={cn(
                  "rounded-2xl border p-4 text-left transition-colors hover:bg-muted/40",
                  active && "border-foreground bg-muted/40 ring-1 ring-foreground",
                )}
                disabled={loading}
                onClick={() => toggle(option.id)}
                type="button"
              >
                <span className="block text-sm font-medium">
                  {option.label}
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {option.detail}
                </span>
              </button>
            );
          })}
        </div>

        {error ? (
          <div className="text-center">
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
            <Button
              className="mt-1"
              onClick={() => void refresh()}
              size="sm"
              type="button"
              variant="ghost"
            >
              Try again
            </Button>
          </div>
        ) : null}

        <DialogFooter>
          <Button
            disabled={loading}
            onClick={() => void finish(true)}
            type="button"
            variant="ghost"
          >
            Not now
          </Button>
          <Button
            disabled={loading}
            onClick={() => void finish(false)}
            type="button"
          >
            {loading ? "Saving…" : "Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
