"use client";

import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { getProfileAction, saveProfileAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProfileDto } from "@/lib/profile/serialize";
import {
  formatMeasurements,
  parseMeasurements,
  type MeasurementParts,
} from "@/lib/profile/physical";
import { profileDiff } from "@/lib/profile/validation";

type FormState = MeasurementParts;

function fromDto(dto: ProfileDto | null): FormState {
  return parseMeasurements(dto?.measurements);
}

const FIELD_ORDER: readonly (keyof MeasurementParts)[] = [
  "shirt",
  "pants",
  "dress",
  "jacket",
  "shoe",
  "chest",
  "waist",
  "hips",
  "inseam",
];

export function ShopSettings({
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

  useEffect(() => {
    if (draft) return;
    let active = true;
    const refresh = () => {
      void getProfileAction()
        .then((profile) => {
          if (active) setBaseline(profile);
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [draft]);

  const labels = useMemo<Record<keyof MeasurementParts, string>>(
    () => ({
      shirt: "Shirt",
      pants: "Pants",
      dress: "Dress",
      jacket: "Jacket",
      shoe: "Shoe",
      chest: "Chest",
      waist: "Waist",
      hips: "Hips",
      inseam: "Inseam",
      notes: "Other size notes",
    }),
    [],
  );

  const placeholders = useMemo<Record<keyof MeasurementParts, string>>(
    () => ({
      shirt: "M",
      pants: "32x32",
      dress: "6",
      jacket: "M",
      shoe: "10 US",
      chest: '40"',
      waist: '32"',
      hips: '38"',
      inseam: '30"',
      notes: "Hat, ring, sleeve, favorite brands with fit notes",
    }),
    [],
  );

  const setField = (key: keyof MeasurementParts, value: string) => {
    setDraft((current) => ({ ...(current ?? form), [key]: value }));
  };

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        setSavedAt(null);
        startTransition(async () => {
          try {
            const measurements = formatMeasurements(form) || null;
            const { input, expected } = profileDiff(baseline, { measurements });
            if (Object.keys(input).length) {
              setBaseline(await saveProfileAction(input, expected));
              setSavedAt(new Date().toLocaleTimeString());
            }
            setDraft(null);
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not save sizing profile.",
            );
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
        title="Clothing and shoe sizes"
        description="Pearl uses these values to recommend likely fit when shopping."
      >
        {FIELD_ORDER.map((field) => (
          <Field
            key={field}
            label={labels[field]}
            value={form[field]}
            placeholder={placeholders[field]}
            onChange={(value) => setField(field, value)}
            disabled={pending}
          />
        ))}
        <Field
          label={labels.notes}
          value={form.notes}
          placeholder={placeholders.notes}
          onChange={(value) => setField("notes", value)}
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
  placeholder,
  disabled,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
    </label>
  );
}
