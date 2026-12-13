import { Component, memo, useMemo, type FC, type ReactNode } from "react";
import { View } from "react-native";
import {
  ActionProvider,
  Renderer,
  StateProvider,
  VisibilityProvider,
} from "@json-render/react-native";
import type { Spec } from "@json-render/core";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { Text } from "@/components/ui/text";
import { parseInlineSpec } from "../../../lib/json-render/inline-spec";
import { chatRegistry } from "@/components/json-render/registry";

class SpecErrorBoundary extends Component<
  { readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <View
          accessibilityRole="text"
          className="border-border/60 bg-muted/20 my-1 rounded-xl border px-3.5 py-2.5"
        >
          <Text variant="secondary" tone="muted">
            Couldn&apos;t display this card.
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const SpecSkeleton: FC = () => (
  <View
    accessibilityRole="progressbar"
    accessibilityLabel="Loading card"
    className="border-border/50 bg-muted/20 my-1 gap-2.5 rounded-xl border px-3.5 py-3"
  >
    <View className="bg-muted-foreground/15 h-4 w-1/3 rounded" />
    <View className="bg-muted-foreground/10 h-3 w-3/4 rounded" />
    <View className="bg-muted-foreground/10 h-3 w-1/2 rounded" />
  </View>
);

const SpecBlock: FC<{
  readonly spec: Spec;
  readonly loading: boolean;
  readonly onReply: (message: string) => void;
}> = ({ spec, loading, onReply }) => {
  const handlers = useMemo(
    () => ({
      reply: async (params: Record<string, unknown>) => {
        if (loading) return;
        const message =
          typeof params.message === "string" ? params.message.trim() : "";
        if (message) onReply(message);
      },
    }),
    [loading, onReply],
  );

  const hasRootElement = Boolean(spec.root && spec.elements[spec.root]);
  if (!hasRootElement) {
    return loading ? <SpecSkeleton /> : null;
  }

  return (
    <View
      className="my-1 max-w-full"
      accessibilityState={{ busy: loading }}
    >
      <SpecErrorBoundary>
        <StateProvider initialState={spec.state ?? {}}>
          <VisibilityProvider>
            <ActionProvider handlers={handlers}>
              <Renderer
                spec={spec}
                registry={chatRegistry}
                includeStandard={false}
                loading={loading}
                fallback={() => null}
              />
            </ActionProvider>
          </VisibilityProvider>
        </StateProvider>
      </SpecErrorBoundary>
    </View>
  );
};

/**
 * Assistant text part that may embed one or more inline json-render specs.
 * Falls back to MarkdownText when there is no UI, and renders a calm card
 * skeleton while a ```spec fence streams before `/root` resolves.
 */
export const AssistantInlineText: FC = memo(function AssistantInlineText() {
  const aui = useAui();
  const text = useAuiState((s) => {
    const part = s.part;
    return part.type === "text" && typeof part.text === "string"
      ? part.text
      : "";
  });
  // Isolate the word-reveal cursor per message/part so concurrent chats
  // (and multi-part replies) do not share one module-level counter.
  const revealKey = useAuiState((s) => {
    const part = s.part;
    const partId =
      part.type === "text" && "id" in part && typeof part.id === "string"
        ? part.id
        : "text";
    return `${s.message.id}:${partId}`;
  });
  // Match web StreamingMarkdownText: settled parts hand off to Marked; missing
  // part status follows the turn so live deltas still pace.
  const partStreaming = useAuiState((s) => {
    const part = s.part;
    if (part.type !== "text") return false;
    const partStatus = part.status?.type;
    if (partStatus === "complete" || partStatus === "incomplete") return false;
    if (partStatus === "running") return true;
    return (
      s.message.role === "assistant" && s.message.status?.type === "running"
    );
  });
  const messageRunning = useAuiState(
    (s) =>
      s.message.role === "assistant" && s.message.status?.type === "running",
  );
  const textStatus = partStreaming
    ? ({ type: "running" } as const)
    : ({ type: "complete" } as const);

  const parsed = useMemo(
    () => parseInlineSpec(text, { complete: !messageRunning }),
    [text, messageRunning],
  );

  if (!parsed.hasSpec && !parsed.specPending) {
    return (
      <MarkdownText
        type="text"
        text={text}
        status={textStatus}
        revealKey={revealKey}
      />
    );
  }

  return (
    <View className="flex-col gap-3">
      {parsed.segments.map((segment, index) => {
        if (segment.type === "text") {
          if (!segment.text.trim()) return null;
          return (
            <MarkdownText
              key={`text-${index}`}
              type="text"
              text={segment.text}
              status={
                index === parsed.segments.length - 1
                  ? textStatus
                  : ({ type: "complete" } as const)
              }
              revealKey={`${revealKey}:${index}`}
            />
          );
        }
        if (segment.type === "spec-pending") {
          return <SpecSkeleton key={`spec-pending-${index}`} />;
        }
        return (
          <SpecBlock
            key={`spec-${index}`}
            spec={segment.spec}
            loading={messageRunning}
            onReply={(message) => {
              aui.thread.append(message);
            }}
          />
        );
      })}
    </View>
  );
});
