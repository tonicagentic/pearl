"use client";

import { cn } from "@/lib/utils";

/** Compact editable property control (status / priority / date). */
export function PropertyPill({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (next: string) => void;
  readonly disabled?: boolean;
  readonly className?: string;
}) {
  return (
    <label
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-xs text-muted-foreground",
        className,
      )}
    >
      <span className="sr-only">{label}</span>
      <select
        className="max-w-[10rem] bg-transparent text-xs text-foreground outline-none"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DatePill({
  label,
  value,
  onChange,
  disabled,
}: {
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (next: string | null) => void;
  readonly disabled?: boolean;
}) {
  return (
    <label className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-xs text-muted-foreground">
      <span className="text-[10px] uppercase tracking-wide">{label}</span>
      <input
        type="date"
        className="bg-transparent text-xs text-foreground outline-none"
        disabled={disabled}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      />
    </label>
  );
}
