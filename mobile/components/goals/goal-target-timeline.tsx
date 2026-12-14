import { useMemo, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { CalendarIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PropertyPill } from "@/components/projects/project-detail/shared";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { usePearlScreenBackground } from "@/src/navigation-theme";

function formatDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDay(ymd: string): Date {
  return new Date(`${ymd}T12:00:00`);
}

function startOfLocalDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function formatTargetDay(date: Date): string {
  const now = new Date();
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear()
      ? {}
      : { year: "numeric" }),
  });
}

function daysBetween(from: Date, to: Date): number {
  const ms =
    startOfLocalDay(to).getTime() - startOfLocalDay(from).getTime();
  return Math.round(ms / 86_400_000);
}

function daysLabelFor(remaining: number | null): string {
  if (remaining === null) return "No target";
  if (remaining === 0) return "Due today";
  if (remaining > 0) {
    return `${remaining} day${remaining === 1 ? "" : "s"}`;
  }
  const overdue = Math.abs(remaining);
  return `${overdue} day${overdue === 1 ? "" : "s"}`;
}

function daysCaptionFor(remaining: number | null): string {
  if (remaining === null) return "Set a date";
  if (remaining === 0) return "Target";
  if (remaining > 0) return "until";
  return "overdue";
}

/** Compact days-until → line → target strip. */
export function GoalTargetTimelineGraphic({
  value,
  compact = false,
}: {
  readonly value: string;
  readonly compact?: boolean;
}) {
  const today = useMemo(() => startOfLocalDay(new Date()), []);
  const target = value ? parseDay(value) : null;
  const remaining = target ? daysBetween(today, target) : null;
  const overdue = remaining !== null && remaining < 0;

  return (
    <View
      className={cn(
        "flex-row items-center",
        compact ? "gap-2" : "gap-2.5",
      )}
    >
      <View className="min-w-0 shrink-0">
        <Text
          className={cn(
            "font-semibold tracking-tight",
            compact ? "text-base" : "text-lg",
            overdue ? "text-destructive" : "text-foreground",
          )}
          numberOfLines={1}
        >
          {daysLabelFor(remaining)}
        </Text>
        <Text
          variant="caption"
          className={cn("mt-0.5", overdue ? "text-destructive" : undefined)}
        >
          {daysCaptionFor(remaining)}
        </Text>
      </View>

      <View className="mx-1 h-px min-w-6 flex-1 bg-border" />

      <View className="min-w-0 shrink-0 items-end">
        <Text
          variant={compact ? "caption" : "body"}
          weight="medium"
          numberOfLines={1}
        >
          {target ? formatTargetDay(target) : "Set date"}
        </Text>
        <Text variant="caption" className="mt-0.5">
          Target
        </Text>
      </View>
    </View>
  );
}

function targetPillLabel(value: string): string {
  if (!value) return "Target";
  const target = parseDay(value);
  const remaining = daysBetween(startOfLocalDay(new Date()), target);
  if (remaining === 0) return "Today";
  if (remaining > 0 && remaining <= 14) {
    return `${remaining}d · ${formatTargetDay(target)}`;
  }
  return formatTargetDay(target);
}

/** Editable days-until → target timeline with a native bottom sheet picker. */
export function GoalTargetTimeline({
  value,
  onChange,
  variant = "card",
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** `pill` matches Linear-style property chips on goal Overview. */
  readonly variant?: "card" | "pill";
}) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const selected = value ? parseDay(value) : new Date();
  const remaining =
    value
      ? daysBetween(startOfLocalDay(new Date()), parseDay(value))
      : null;
  const a11yDays = daysLabelFor(remaining);
  const a11yCaption = daysCaptionFor(remaining);
  const overdue = remaining !== null && remaining < 0;

  const close = () => setOpen(false);
  const openPicker = () => setOpen(true);

  return (
    <View>
      {variant === "pill" ? (
        <PropertyPill
          label={targetPillLabel(value)}
          icon={
            <Icon
              as={CalendarIcon}
              className={
                overdue
                  ? "size-3.5 text-destructive"
                  : "size-3.5 text-muted-foreground"
              }
            />
          }
          onPress={openPicker}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            value
              ? `${a11yDays} ${a11yCaption} ${formatTargetDay(selected)}. Tap to edit target.`
              : "Set a target date"
          }
          className="overflow-hidden rounded-2xl border border-border/40 bg-muted/30 px-3.5 py-3"
          onPress={openPicker}
        >
          <GoalTargetTimelineGraphic value={value} />
        </Pressable>
      )}

      {Platform.OS === "android" && open ? (
        <DateTimePicker
          value={selected}
          mode="date"
          display="default"
          presentation="dialog"
          onValueChange={(_event, date) => {
            onChange(formatDay(date));
            setOpen(false);
          }}
          onDismiss={close}
        />
      ) : null}

      {Platform.OS === "ios" ? (
        <BottomSheet
          isPresented={open}
          onDismiss={close}
          snapPoints={[{ fraction: 0.6 }]}
          containerColor={backgroundColor}
          contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
        >
          <RNHostView>
            <View
              className="px-4 pt-1"
              style={{ paddingBottom: Math.max(insets.bottom, 16) }}
            >
              <View className="mb-2 flex-row items-center justify-between">
                <Pressable
                  accessibilityRole="button"
                  className="min-h-11 justify-center px-1"
                  onPress={() => {
                    onChange("");
                    close();
                  }}
                >
                  <Text>Clear</Text>
                </Pressable>
                <Text variant="title">Target</Text>
                <Pressable
                  accessibilityRole="button"
                  className="min-h-11 justify-center px-1"
                  onPress={close}
                >
                  <Text weight="medium">Done</Text>
                </Pressable>
              </View>
              <DateTimePicker
                value={selected}
                mode="date"
                display="inline"
                onValueChange={(_event, date) => {
                  onChange(formatDay(date));
                }}
              />
            </View>
          </RNHostView>
        </BottomSheet>
      ) : null}
    </View>
  );
}
