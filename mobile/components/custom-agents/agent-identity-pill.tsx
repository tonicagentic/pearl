import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { BotIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type {
  AgentMarkBrows,
  AgentMarkGaze,
  AgentMarkMotion,
  AgentMarkShape,
  AgentMarkTalk,
} from "../../../lib/custom-agents/mark";

const PILL_CHROME =
  "h-8 max-w-[11rem] flex-row items-center gap-1.5 rounded-full border border-border bg-muted/50 px-1.5 pr-2.5";

/** Attachment pill for Pearl / custom-agent threads. */
export function AgentIdentityPill({
  name,
  onPress,
}: {
  readonly name: string;
  /** @deprecated Kept for call-site compatibility; unused. */
  readonly accent?: string;
  /** @deprecated Kept for call-site compatibility; unused. */
  readonly markShape?: AgentMarkShape;
  /** @deprecated Kept for call-site compatibility; unused. */
  readonly markTalk?: AgentMarkTalk;
  /** @deprecated Kept for call-site compatibility; unused. */
  readonly markBrows?: AgentMarkBrows;
  /** @deprecated Kept for call-site compatibility; unused. */
  readonly markGaze?: AgentMarkGaze;
  /** @deprecated Kept for call-site compatibility; unused. */
  readonly motion?: AgentMarkMotion;
  /** @deprecated Kept for call-site compatibility; unused. */
  readonly heightRatio?: number;
  readonly onPress?: () => void;
}) {
  const label = name.trim() || "Agent";
  const body = (
    <>
      <Icon as={BotIcon} className="size-4 text-muted-foreground" />
      <Text
        variant="caption"
        tone="default"
        weight="medium"
        numberOfLines={1}
        className="shrink"
      >
        {label}
      </Text>
    </>
  );
  // h-8 fits the taller pearl silhouette (16 → ~18 + flap room).
  if (!onPress) {
    return <View className={PILL_CHROME}>{body}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} actions`}
      hitSlop={6}
      onPress={onPress}
      className={`${PILL_CHROME} active:opacity-80`}
    >
      {body}
    </Pressable>
  );
}

/** Same chrome as the agent pill, with a project mark instead of Pearl. */
export function ProjectIdentityPill({
  name,
  onPress,
  mark,
}: {
  readonly name: string;
  readonly onPress?: () => void;
  readonly mark: ReactNode;
}) {
  const label = name.trim() || "Project";
  const body = (
    <>
      {mark}
      <Text
        variant="caption"
        tone="default"
        weight="medium"
        numberOfLines={1}
        className="shrink"
      >
        {label}
      </Text>
    </>
  );
  if (!onPress) {
    return <View className={PILL_CHROME}>{body}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} actions`}
      hitSlop={6}
      onPress={onPress}
      className={`${PILL_CHROME} active:opacity-80`}
    >
      {body}
    </Pressable>
  );
}
