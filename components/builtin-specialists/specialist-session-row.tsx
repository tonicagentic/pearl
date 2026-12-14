"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SparklesIcon } from "@/components/ui/icons";

import { deleteChatAction } from "@/app/actions/chat";

export function SpecialistSessionRow({
  chatId,
  title,
  updatedAt,
  specialistLabel,
}: {
  readonly chatId: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly specialistLabel: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const sessionTitle = title.trim() || "New chat";

  return (
    <li className="flex items-center gap-1 px-1 py-1">
      <Link
        className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-md px-2 py-2 hover:bg-muted/40"
        href={`/chat/${chatId}`}
        aria-label={`Open ${specialistLabel} session: ${sessionTitle}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <SparklesIcon className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{sessionTitle}</div>
            <div className="truncate text-xs text-muted-foreground">
              {specialistLabel} · {new Date(updatedAt).toLocaleString()}
            </div>
          </div>
        </div>
        <span className="text-xs text-muted-foreground">Open</span>
      </Link>
      <button
        type="button"
        disabled={pending}
        className="rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted/60 hover:text-destructive disabled:opacity-50"
        aria-label={`Delete ${specialistLabel} session: ${sessionTitle}`}
        onClick={() => {
          if (
            !window.confirm(
              `Delete this ${specialistLabel} session? This cannot be undone.`,
            )
          ) {
            return;
          }
          startTransition(async () => {
            await deleteChatAction(chatId);
            router.refresh();
          });
        }}
      >
        {pending ? "…" : "Delete"}
      </button>
    </li>
  );
}
