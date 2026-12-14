"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SettingsIcon } from "@/components/ui/icons";

import {
  deleteCustomAgentAction,
  updateCustomAgentAction,
} from "@/app/actions/custom-agents";
import { AgentConfigPanel } from "@/components/custom-agents/agent-config-panel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type HubAgentSettingsSeed = {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
};

/** Settings entry from the Agents hub for a custom agent row. */
export function HubAgentSettingsButton({
  agent,
}: {
  readonly agent: HubAgentSettingsSeed;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(agent.name);
  const [instructions, setInstructions] = useState(agent.instructions);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    setName(agent.name);
    setInstructions(agent.instructions);
    setError(null);
  }, [open, agent]);

  return (
    <>
      <button
        type="button"
        aria-label={`Settings for ${agent.name}`}
        className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
        onClick={() => setOpen(true)}
      >
        <SettingsIcon className="size-4" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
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
                  await updateCustomAgentAction({
                    agentId: agent.id,
                    name,
                    instructions,
                  });
                  setOpen(false);
                  router.refresh();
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
                      setOpen(false);
                      router.refresh();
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
                  onClick={() => setOpen(false)}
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
    </>
  );
}
