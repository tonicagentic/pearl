"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { saveProfileAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProfileDto } from "@/lib/profile/serialize";
import type { ProfileFormInput } from "@/lib/profile/validation";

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

function toInput(form: FormState): ProfileFormInput {
  return {
    displayName: form.displayName,
    birthdate: form.birthdate.trim() || null,
  };
}

export function IdentitySettings({
  initialProfile,
}: {
  readonly initialProfile: ProfileDto | null;
}) {
  const [form, setForm] = useState<FormState>(() => fromDto(initialProfile));
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSavedAt(null);
        startTransition(() => {
          void saveProfileAction(toInput(form))
            .then((dto) => {
              setForm(fromDto(dto));
              setSavedAt(new Date().toLocaleTimeString());
            })
            .catch((cause: unknown) => {
              setError(
                cause instanceof Error ? cause.message : "Could not save.",
              );
            });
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
