"use client";

import { useSyncExternalStore } from "react";
import { EyeOffIcon } from "@/components/ui/icons";

import {
  getEphemeralMode,
  subscribeEphemeralMode,
  toggleEphemeralMode,
} from "@/app/_components/ephemeral-mode";
import { cn } from "@/lib/utils";

/** Toggle for off-the-record Temporary chat (skipped from history & memory). */
export function ComposerEphemeralToggle({
  disabled = false,
}: {
  readonly disabled?: boolean;
}) {
  const active = useSyncExternalStore(
    subscribeEphemeralMode,
    getEphemeralMode,
    getEphemeralMode,
  );

  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={
        active
          ? "Temporary chat on — not saved to history or memory"
          : "Enable temporary chat"
      }
      title={
        active
          ? "Temporary chat on: not saved to history or memory"
          : "Temporary chat: skip history and memory"
      }
      disabled={disabled}
      onClick={toggleEphemeralMode}
      className={cn(
        "flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
        active
          ? "bg-foreground text-background"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <EyeOffIcon className="size-3.5" />
      {active ? <span>Temporary</span> : null}
    </button>
  );
}
