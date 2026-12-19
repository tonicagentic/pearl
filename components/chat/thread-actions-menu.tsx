"use client";

import { useEffect, useState } from "react";
import { useEveEvents } from "@assistant-ui/eve";
import { CoinsIcon, EllipsisIcon, Trash2Icon } from "@/components/ui/icons";

import { useChatShell } from "@/app/_components/chat-shell-context";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { ThreadTraceEvent } from "@/lib/usage/thread-trace";

/**
 * Thread-level actions for the open chat: cost breakdown drawer and delete.
 * Must render inside the eve runtime (uses `useEveEvents`).
 */
export function ThreadActionsMenu({
  chatId,
  className,
}: {
  readonly chatId: string | null;
  readonly className?: string;
}) {
  const { deleteChat, viewer } = useChatShell();
  const events = useEveEvents() as readonly ThreadTraceEvent[];
  const [costOpen, setCostOpen] = useState(false);
  const [diagnosticsExcluded, setDiagnosticsExcluded] = useState(false);
  const [savingDiagnostics, setSavingDiagnostics] = useState(false);
  const hasMessages = events.some(
    (event) =>
      event.type === "message.received" ||
      event.type === "delivery.consumed" ||
      event.type === "model.started" ||
      event.type === "usage.recorded" ||
      event.type === "step.started" ||
      event.type === "step.completed",
  );

  if (!hasMessages) {
    return null;
  }

  const onDelete = () => {
    if (!chatId) {
      return;
    }

    if (
      !window.confirm(
        "Delete this thread? This cannot be undone.",
      )
    ) {
      return;
    }

    void deleteChat(chatId);
  };

  const toggleDiagnostics = async () => {
    if (!chatId || savingDiagnostics) return;
    setSavingDiagnostics(true);
    try {
      const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}/diagnostics`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ excluded: !diagnosticsExcluded }),
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { excluded?: boolean };
      setDiagnosticsExcluded(Boolean(data.excluded));
    } finally {
      setSavingDiagnostics(false);
    }
  };

  useEffect(() => {
    if (!chatId) return;
    void (async () => {
      try {
        const res = await fetch(
          `/api/chats/${encodeURIComponent(chatId)}/diagnostics`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as { excluded?: boolean };
        setDiagnosticsExcluded(Boolean(data.excluded));
      } catch {
        // Keep default false when unavailable.
      }
    })();
  }, [chatId]);

  return (
    <>
      <div
        className={cn(
          "pointer-events-auto",
          // Leave room for the signed-out auth controls in the shell chrome.
          !viewer && "mr-20 sm:mr-24",
          className,
        )}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label="Thread actions"
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <EllipsisIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6}>
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setCostOpen(true);
              }}
            >
              <CoinsIcon className="size-4" />
              Cost
            </DropdownMenuItem>
            {chatId ? (
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault();
                  void toggleDiagnostics();
                }}
                disabled={savingDiagnostics}
              >
                {diagnosticsExcluded ? "Include this chat in diagnostics" : "Exclude this chat from diagnostics"}
              </DropdownMenuItem>
            ) : null}
            {chatId ? (
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault();
                  onDelete();
                }}
                variant="destructive"
              >
                <Trash2Icon className="size-4" />
                Delete
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <ThreadCostDrawer
        open={costOpen}
        onOpenChange={setCostOpen}
        events={events}
      />
    </>
  );
}
