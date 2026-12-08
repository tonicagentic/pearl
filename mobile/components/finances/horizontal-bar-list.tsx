import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";

export type HorizontalBarItem = {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly valueLabel: string;
  readonly color?: string;
  readonly muted?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly onSelect?: () => void;
};

/** Labeled horizontal bars scaled to the max absolute value in the list. */
export function HorizontalBarList({
  items,
  mutedColor,
  foregroundColor,
  trackColor,
  empty,
}: {
  readonly items: readonly HorizontalBarItem[];
  readonly mutedColor?: string;
  readonly foregroundColor?: string;
  readonly trackColor?: string;
  readonly empty?: string;
}) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));

  if (items.length === 0) {
    return (
      <Text variant="secondary" style={{ color: mutedColor }}>
        {empty ?? "Nothing to chart yet."}
      </Text>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      {items.map((item) => {
        const widthPct = Math.max(
          0,
          Math.min(100, (Math.abs(item.value) / max) * 100),
        );
        const body = (
          <View style={{ gap: 4 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Text
                variant="secondary"
                numberOfLines={1}
                style={{
                  flex: 1,
                  color: item.selected ? foregroundColor : mutedColor,
                  fontWeight: item.selected ? "500" : undefined,
                }}
              >
                {item.label}
              </Text>
              <Text variant="body" style={{ color: foregroundColor }}>
                {item.valueLabel}
              </Text>
            </View>
            <View
              style={{
                height: 8,
                borderRadius: 999,
                backgroundColor: trackColor ?? "rgba(127,127,127,0.2)",
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  height: "100%",
                  width: `${widthPct}%`,
                  borderRadius: 999,
                  backgroundColor: item.color ?? foregroundColor ?? "#3d6b5a",
                  opacity: item.muted ? 0.35 : 0.85,
                }}
              />
            </View>
          </View>
        );

        if (item.onSelect) {
          return (
            <Pressable
              key={item.id}
              disabled={item.disabled}
              onPress={item.onSelect}
              style={{
                opacity: item.disabled ? 0.45 : 1,
                paddingVertical: 2,
                paddingHorizontal: 2,
                borderRadius: 8,
                backgroundColor: item.selected
                  ? "rgba(127,127,127,0.15)"
                  : "transparent",
              }}
            >
              {body}
            </Pressable>
          );
        }

        return (
          <View key={item.id} style={{ paddingHorizontal: 2 }}>
            {body}
          </View>
        );
      })}
    </View>
  );
}
