import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";

export type VerticalBarDueUrgency =
  | "overdue"
  | "due_soon"
  | "upcoming"
  | "filed";

export type VerticalBarItem = {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly valueLabel?: string;
  readonly color?: string;
  readonly muted?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly onSelect?: () => void;
  readonly due?: {
    readonly urgency: VerticalBarDueUrgency;
    readonly title: string;
    readonly amountLabel?: string;
  };
};

function dueColor(urgency: VerticalBarDueUrgency): string {
  switch (urgency) {
    case "overdue":
      return "#ef4444";
    case "due_soon":
      return "#f59e0b";
    case "filed":
      return "#10b981";
    default:
      return "#737373";
  }
}

/** Column chart with category labels on the x-axis. */
export function VerticalBarChart({
  items,
  mutedColor,
  foregroundColor,
  empty,
  height = 148,
}: {
  readonly items: readonly VerticalBarItem[];
  readonly mutedColor?: string;
  readonly foregroundColor?: string;
  readonly empty?: string;
  readonly height?: number;
}) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  const hasDueDots = items.some((i) => i.due);
  const hasDueAmounts = items.some((i) => i.due?.amountLabel);

  if (items.length === 0) {
    return (
      <Text variant="secondary" style={{ color: mutedColor }}>
        {empty ?? "Nothing to chart yet."}
      </Text>
    );
  }

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 3,
          height,
        }}
      >
        {items.map((item) => {
          const hPct = Math.max(
            item.value === 0 ? 0 : 2,
            (Math.abs(item.value) / max) * 100,
          );
          const bar = (
            <View
              style={{
                flex: 1,
                height: "100%",
                justifyContent: "flex-end",
                alignItems: "center",
                gap: 3,
              }}
            >
              <View
                style={{
                  width: "100%",
                  maxWidth: 28,
                  height: `${hPct}%`,
                  borderRadius: 3,
                  backgroundColor: item.color ?? "#3d6b5a",
                  opacity:
                    item.muted || item.disabled
                      ? 0.28
                      : item.selected
                        ? 1
                        : 0.85,
                }}
              />
              {item.due ? (
                <View
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 999,
                    backgroundColor: dueColor(item.due.urgency),
                  }}
                  accessibilityLabel={
                    item.due.amountLabel
                      ? `${item.due.title}: ${item.due.amountLabel}`
                      : item.due.title
                  }
                />
              ) : (
                <View style={{ width: 7, height: 7 }} />
              )}
              {hasDueAmounts ? (
                <Text
                  variant="caption"
                  numberOfLines={1}
                  style={{
                    color: item.due
                      ? dueColor(item.due.urgency)
                      : "transparent",
                    fontSize: 9,
                    fontWeight: "500",
                    lineHeight: 11,
                    minHeight: 11,
                  }}
                >
                  {item.due?.amountLabel ?? " "}
                </Text>
              ) : null}
              <Text
                variant="caption"
                style={{
                  color: item.selected ? foregroundColor : mutedColor,
                  fontWeight: item.selected ? "600" : undefined,
                  fontSize: 10,
                }}
              >
                {item.label}
              </Text>
            </View>
          );

          if (item.onSelect) {
            return (
              <Pressable
                key={item.id}
                disabled={item.disabled}
                onPress={item.onSelect}
                style={{ flex: 1, height: "100%" }}
              >
                {bar}
              </Pressable>
            );
          }

          return (
            <View key={item.id} style={{ flex: 1, height: "100%" }}>
              {bar}
            </View>
          );
        })}
      </View>
      {hasDueDots ? (
        <Text variant="caption" style={{ color: mutedColor, fontSize: 11 }}>
          Dots mark tax dues
          {hasDueAmounts ? " with estimated amounts due" : ""}.
        </Text>
      ) : null}
    </View>
  );
}
