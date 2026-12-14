import { memo, useMemo, type FC } from "react";
import { View } from "react-native";
import {
  ActionProvider,
  Renderer,
  StateProvider,
  VisibilityProvider,
} from "@json-render/react-native";
import type { Spec } from "@json-render/core";
import { ArchiveIcon, ReplyIcon } from "@/components/ui/icons";

import { chatRegistry } from "@/components/json-render/registry";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { FeedPanelDto } from "@/src/feed-client";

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
    <View className="mt-2 overflow-hidden rounded-xl border border-border bg-muted/30 px-3 py-2">
      <StateProvider
        initialState={initialState}
        onStateChange={handleStateChange}
      >
        <VisibilityProvider>
          <ActionProvider handlers={handlers}>
            <Renderer
              spec={spec}
              registry={chatRegistry}
              includeStandard={false}
              loading={false}
              fallback={() => null}
            />
          </ActionProvider>
        </VisibilityProvider>
      </StateProvider>
    </View>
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
    <View className="gap-3 rounded-[20px] bg-card px-[18px] py-4">
      <View className="min-w-0 gap-1">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text variant="label">{panel.title}</Text>
          {panel.pinned ? (
            <Text
              variant="secondary"
              tone="muted"
              className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide"
            >
              Pinned
            </Text>
          ) : null}
        </View>
        {panel.subtitle ? (
          <Text variant="secondary" tone="muted">
            {panel.subtitle}
          </Text>
        ) : null}
        {renderSpec ? (
          <PanelSpecPreview
            spec={renderSpec}
            stateJson={panel.stateJson}
            onReplyMessage={(message) => onReply(message)}
            onStateChange={onStateChange}
          />
        ) : (
          <Text variant="secondary" tone="muted" className="mt-1">
            {summarizeSpec(panel.specJson)}
          </Text>
        )}
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button
          label="Reply"
          icon={ReplyIcon}
          variant="secondary"
          size="sm"
          onPress={() => onReply()}
        />
        <Button
          label="Archive"
          icon={ArchiveIcon}
          variant="ghost"
          size="sm"
          onPress={onArchive}
        />
      </View>
    </View>
  );
}
