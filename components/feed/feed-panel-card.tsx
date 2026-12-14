"use client";

import { memo, useMemo, type FC } from "react";
import {
  ActionProvider,
  Renderer,
  StateProvider,
  VisibilityProvider,
} from "@json-render/react";
import type { Spec } from "@json-render/core";
import { ArchiveIcon, ReplyIcon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { chatRegistry } from "@/components/json-render/registry";
import type { FeedPanelDto } from "@/components/feed/feed-hub";

function summarizeSpec(spec: Record<string, unknown>): string {
  const root = typeof spec.root === "string" ? spec.root : null;
  const elements = spec.elements;
  const count =
    elements && typeof elements === "object"
      ? Object.keys(elements as object).length
      : 0;
  if (root) return `${root}${count ? ` · ${count} elements` : ""}`;
  if (count) return `${count} elements`;
  return "Custom panel";
}

function asRenderableSpec(
  specJson: Record<string, unknown>,
): Spec | null {
  if (typeof specJson.root !== "string") return null;
  const elements = specJson.elements;
  if (!elements || typeof elements !== "object") return null;
  return specJson as unknown as Spec;
}

const PanelSpecPreview: FC<{
  readonly spec: Spec;
  readonly stateJson: Record<string, unknown>;
  readonly onReplyMessage: (message: string) => void;
  readonly onStateChange?: (state: Record<string, unknown>) => void;
}> = memo(function PanelSpecPreview({
  spec,
  stateJson,
  onReplyMessage,
  onStateChange,
}) {
  const initialState = useMemo(
    () => ({ ...(spec.state ?? {}), ...stateJson }),
    [spec.state, stateJson],
  );

  const handlers = useMemo(
    () => ({
      reply: async (params: Record<string, unknown>) => {
        const message =
          typeof params.message === "string" ? params.message.trim() : "";
        if (message) onReplyMessage(message);
      },
    }),
    [onReplyMessage],
  );

  const handleStateChange = useMemo(
    () =>
      onStateChange
        ? (
            changes: ReadonlyArray<{
              readonly path: string;
              readonly value: unknown;
            }>,
          ) => {
            const next = { ...initialState };
            for (const change of changes) {
              next[change.path] = change.value;
            }
            onStateChange(next);
          }
        : undefined,
    [initialState, onStateChange],
  );

  return (
    <div className="mt-2 overflow-hidden rounded-md border bg-muted/30 px-3 py-2">
      <StateProvider
        initialState={initialState}
        onStateChange={handleStateChange}
      >
        <VisibilityProvider>
          <ActionProvider handlers={handlers}>
            <Renderer
              spec={spec}
              registry={chatRegistry}
              loading={false}
              fallback={() => null}
            />
          </ActionProvider>
        </VisibilityProvider>
      </StateProvider>
    </div>
  );
});

export function FeedPanelCard({
  panel,
  onReply,
  onArchive,
  onStateChange,
}: {
  readonly panel: FeedPanelDto;
  readonly onReply: (seedMessage?: string) => void;
  readonly onArchive: () => void;
  readonly onStateChange?: (state: Record<string, unknown>) => void;
}) {
  const renderSpec = useMemo(
    () => asRenderableSpec(panel.specJson),
    [panel.specJson],
  );

  return (
    <article className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-medium">{panel.title}</h3>
          {panel.pinned ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
              Pinned
            </span>
          ) : null}
        </div>
        {panel.subtitle ? (
          <p className="mt-1 text-sm text-muted-foreground">{panel.subtitle}</p>
        ) : null}
        {renderSpec ? (
          <PanelSpecPreview
            spec={renderSpec}
            stateJson={panel.stateJson}
            onReplyMessage={(message) => onReply(message)}
            onStateChange={onStateChange}
          />
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            {summarizeSpec(panel.specJson)}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => onReply()}>
          <ReplyIcon className="size-3.5" />
          Reply
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onArchive}>
          <ArchiveIcon className="size-3.5" />
          Archive
        </Button>
      </div>
    </article>
  );
}
