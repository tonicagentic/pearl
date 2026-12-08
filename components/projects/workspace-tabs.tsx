"use client";

import { cn } from "@/lib/utils";

export type WorkspaceTab = {
  readonly id: string;
  readonly label: string;
};

/** Horizontal tab strip for project / goal workspaces. */
export function WorkspaceTabs({
  tabs,
  value,
  onChange,
}: {
  readonly tabs: readonly WorkspaceTab[];
  readonly value: string;
  readonly onChange: (id: string) => void;
}) {
  return (
    <div
      className="flex flex-wrap gap-1 border-b border-border/80 pb-px"
      role="tablist"
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            className={cn(
              "rounded-t-md px-3 py-1.5 text-sm transition-colors",
              selected
                ? "border-b-2 border-foreground font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
