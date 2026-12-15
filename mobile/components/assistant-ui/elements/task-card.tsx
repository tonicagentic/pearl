import type { ReactNode } from "react";
import { memo, useState } from "react";
import {
  Ban,
  CheckIcon,
  ChevronRightIcon,
  Loader2Icon,
  XIcon,
} from "@/components/ui/icons";
import { Platform, Pressable, View } from "react-native";
import Animated from "react-native-reanimated";

import { Text } from "@/components/ui/text";
import {
  elapsedMsForRun,
  formatElapsed,
} from "../../../../lib/chat/task-elapsed";
import { cn } from "@/lib/utils";
import { useSecondTick } from "@/src/use-second-tick";
import {
  mono,
  paper,
  stepEnter,
  ShimmerLabel,
  useMotion,
} from "./surfaces";

// RN port of the web task-card element: one paper surface for delegated
// subagent work. Header opens the transcript sheet; result stays in-card.

export type TaskCardState =
  | "working"
  | "waiting"
  | "done"
  | "failed"
  | "cancelled";

export function TaskStateIcon({
  state,
  className,
}: {
  readonly state: TaskCardState;
  readonly className?: string;
}) {
  const motion = useMotion();
  if (state === "done") {
    return (
      <CheckIcon className={cn("size-3.5 shrink-0 text-emerald-500", className)} />
    );
  }
  if (state === "failed") {
    return (
      <XIcon className={cn("size-3.5 shrink-0 text-destructive", className)} />
    );
  }
  if (state === "cancelled") {
    return (
      <Ban className={cn("size-3.5 shrink-0 text-muted-foreground", className)} />
    );
  }
  if (state === "working") {
    return (
      <Loader2Icon
        className={cn("size-3.5 shrink-0 text-muted-foreground", motion && "animate-spin", className)}
      />
    );
  }
  return (
    <View
      className={cn(
        "m-1 size-1.5 shrink-0 rounded-full border border-foreground/35",
        className,
      )}
    />
  );
}

const isRenderable = (node: ReactNode) =>
  node !== undefined && node !== null && node !== false && node !== true;

// Only the digits subscribe to the shared clock. Keep their column stable
// through receipt → start and seconds → minutes, even in a narrow header.
const TaskElapsed = memo(function TaskElapsed({
  startedAt,
  settledAt,
  live,
  elapsed,
}: {
  startedAt?: number;
  settledAt?: number;
  live: boolean;
  elapsed?: string;
}) {
  const ticking = live && startedAt !== undefined && settledAt === undefined && elapsed === undefined;
  const tick = useSecondTick(ticking);
  // A legacy terminal event can lack a timestamp. Freeze on the transition,
  // never at today's wall clock when opening an already settled transcript.
  const [clock, setClock] = useState({ ticking, frozen: undefined as number | undefined });
  if (clock.ticking !== ticking) {
    setClock({ ticking, frozen: ticking ? undefined : tick });
  }
  const ms = elapsedMsForRun({
    startedAt,
    settledAt: settledAt ?? clock.frozen,
    now: tick,
    live,
  });
  const value = elapsed ?? (ms !== undefined ? formatElapsed(ms) : undefined);
  if (!value && !live) return null;
  return (
    <Text
      variant="caption"
      tone="muted"
      numberOfLines={1}
      className={cn(mono, "w-14 shrink-0 text-right tabular-nums")}
    >
      {value}
    </Text>
  );
});

/**
 * Sticky activity caption: keep the last non-empty live line while the card
 * is live, and stop rendering once the run settles.
 */
function useStickyActivity(
  activity: string | undefined,
  live: boolean,
): string | undefined {
  const label = activity?.trim();
  const [last, setLast] = useState(live ? label : undefined);
  const next = live ? label || last : undefined;
  if (next !== last) setLast(next);
  return next;
}

export function TaskCard({
  label,
  meta,
  activity,
  activityFallback,
  state,
  startedAt,
  settledAt,
  elapsed: elapsedProp,
  result,
  className,
  onPress,
  animateEnter = false,
}: {
  readonly label: string;
  readonly meta?: string | undefined;
  readonly activity?: string | undefined;
  readonly activityFallback?: string | undefined;
  readonly state: TaskCardState;
  readonly startedAt?: number | undefined;
  readonly settledAt?: number | undefined;
  readonly elapsed?: string | undefined;
  readonly result?: ReactNode | undefined;
  readonly className?: string;
  /** Pressable header (opens the subagent); shows a chevron. */
  readonly onPress?: () => void;
  /** Entering motion only on first mount of a new call id. */
  readonly animateEnter?: boolean;
}) {
  const motion = useMotion();
  const nativeMotion = motion && Platform.OS !== "web" && animateEnter;
  const live = state === "working" || state === "waiting";
  const stickyActivity = useStickyActivity(activity, state === "working");
  const caption = live ? stickyActivity ?? activityFallback : undefined;
  const pressable = onPress != null;

  const header = (
    <View className="flex-col gap-1 px-3.5 py-2.5">
      <View className="flex-row items-center gap-2.5">
        <TaskStateIcon state={state} />
        <Text
          variant="secondary"
          tone="default"
          numberOfLines={2}
          className="min-w-0 flex-1"
        >
          {label}
        </Text>
        {meta !== undefined && (
          <Text
            variant="caption"
            tone="muted"
            numberOfLines={1}
            className={cn(mono, "max-w-24 shrink-0")}
          >
            {meta}
          </Text>
        )}
        <TaskElapsed
          startedAt={startedAt}
          settledAt={settledAt}
          live={live && (startedAt !== undefined || activityFallback !== undefined)}
          elapsed={elapsedProp}
        />
        {pressable && (
          <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground" />
        )}
      </View>
      {caption ? (
        <View className="min-h-5 min-w-0 ps-6">
          <ShimmerLabel
            active={state === "working"}
            variant="secondary"
            tone="muted"
            numberOfLines={1}
          >
            {caption}
          </ShimmerLabel>
        </View>
      ) : null}
    </View>
  );

  return (
    <Animated.View
      entering={nativeMotion ? stepEnter : undefined}
      className={cn(
        paper,
        "w-full overflow-hidden rounded-2xl bg-card dark:bg-card",
        className,
      )}
    >
      {pressable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${meta ?? label}`}
          onPress={onPress}
        >
          {header}
        </Pressable>
      ) : (
        header
      )}
      {isRenderable(result) && (
        <View
          className="border-t border-border/60 px-3.5 py-2.5"
        >
          {typeof result === "string" || typeof result === "number" ? (
            <Text
              variant="caption"
              tone="default"
              numberOfLines={2}
              className="leading-relaxed opacity-70"
            >
              {result}
            </Text>
          ) : (
            result
          )}
        </View>
      )}
    </Animated.View>
  );
}
