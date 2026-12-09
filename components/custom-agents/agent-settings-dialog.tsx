"use client";

import { useEffect, useState, useTransition } from "react";

import {
  deleteCustomAgentAction,
  updateCustomAgentAction,
} from "@/app/actions/custom-agents";
import { AgentConfigPanel } from "@/components/custom-agents/agent-config-panel";
import { useActiveCustomAgent } from "@/components/custom-agents/active-custom-agent-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function AgentSettingsDialog({
  open,
  onOpenChange,
  onDeleted,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onDeleted?: () => void;
}) {
  const { agent, updateAgent } = useActiveCustomAgent();
  const [name, setName] = useState(agent?.name ?? "");
  const [instructions, setInstructions] = useState(agent?.instructions ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open || !agent) return;
    setName(agent.name);
    setInstructions(agent.instructions);
    setError(null);
  }, [open, agent]);

  if (!agent) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Agent settings</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            startTransition(async () => {
              try {
                const row = await updateCustomAgentAction({
                  agentId: agent.id,
                  name,
                  instructions,
                });
                updateAgent({
                  name: row.name,
                  instructions: row.instructions,
                  accent: row.accent,
                  markShape: row.markShape,
                  markTalk: row.markTalk,
                  markBrows: row.markBrows,
                  markGaze: row.markGaze,
                });
                onOpenChange(false);
              } catch (cause) {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not save agent settings.",
                );
              }
            });
          }}
        >
          <Input
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            required
            value={name}
          />
          <Textarea
            className="min-h-28"
            maxLength={20_000}
            onChange={(event) => setInstructions(event.target.value)}
            placeholder="Standing instructions"
            value={instructions}
          />
          {error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : null}
          <AgentConfigPanel agentId={agent.id} />
          <div className="flex items-center justify-between gap-2">
            <Button
              disabled={pending}
              onClick={() => {
                if (
                  !window.confirm(
                    `Delete ${agent.name}? This agent and its chat will be removed.`,
                  )
                ) {
                  return;
                }
                setError(null);
                startTransition(async () => {
                  try {
                    await deleteCustomAgentAction({ agentId: agent.id });
                    onOpenChange(false);
                    onDeleted?.();
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not delete agent.",
                    );
                  }
                });
              }}
              type="button"
              variant="destructive"
            >
              Delete
            </Button>
            <div className="flex gap-2">
              <Button
                disabled={pending}
                onClick={() => onOpenChange(false)}
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
              <Button disabled={pending || !name.trim()} type="submit">
                {pending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
