"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { getProfileAction, saveProfileAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProfileDto } from "@/lib/profile/serialize";
import { profileDiff } from "@/lib/profile/validation";

type FormState = {
  displayName: string;
  birthdate: string;
};

function fromDto(dto: ProfileDto | null): FormState {
  return {
    displayName: dto?.displayName ?? "",
    birthdate: dto?.birthdate ?? "",
  };
}

export function IdentitySettings({
  initialProfile,
}: {
  readonly initialProfile: ProfileDto | null;
}) {
  const [baseline, setBaseline] = useState(initialProfile);
  const [draft, setDraft] = useState<FormState | null>(null);
  const form = draft ?? fromDto(baseline);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Chat edits can land after Next prefetched this route or in another tab.
  // Never rebase an in-progress edit onto a change the user has not reviewed.
  useEffect(() => {
    if (draft) return;
    let active = true;
    const refresh = () => {
      void getProfileAction().then(profile => {
        if (active) setBaseline(profile);
      }).catch(() => {});
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [draft]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setDraft((current) => ({ ...(current ?? form), [key]: value }));
  };

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSavedAt(null);
        startTransition(async () => {
          try {
            const { input, expected } = profileDiff(baseline, form);
            if (Object.keys(input).length) {
              setBaseline(await saveProfileAction(input, expected));
              setSavedAt(new Date().toLocaleTimeString());
            }
            setDraft(null);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save. Reload and review your Profile.");
          }
        });
      }}
    >
      {error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Section
        title="About you"
        description="Name and birthday Pearl can use when personal context matters."
      >
        <Field
          label="Display name"
          value={form.displayName}
          onChange={(value) => setField("displayName", value)}
          disabled={pending}
        />
        <Field
          label="Birthday"
          type="date"
          value={form.birthdate}
          onChange={(value) => setField("birthdate", value)}
          disabled={pending}
        />
      </Section>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? (
            <>
              <Loader2Icon className="mr-2 size-4 animate-spin" />
              Saving…
            </>
          ) : (
            "Save"
          )}
        </Button>
        {savedAt ? (
          <span className="text-xs text-muted-foreground">
            Saved at {savedAt}
          </span>
        ) : null}
      </div>
    </form>
  );
}

function Section({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-medium">{title}</h2>
        {description ? (
          <p className="text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  disabled,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly type?: string;
  readonly disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
    </label>
  );
}
