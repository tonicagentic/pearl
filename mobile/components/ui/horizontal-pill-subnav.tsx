import { Pressable, ScrollView, View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type PillSubnavTab<T extends string = string> = {
  readonly key: T;
  readonly label: string;
};

/** Shared horizontal pill tabs (Finances / Track / Goal / Project). */
export function HorizontalPillSubnav<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  readonly tabs: readonly PillSubnavTab<T>[];
  readonly value: T;
  readonly onChange: (key: T) => void;
  readonly className?: string;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className={cn("mb-3", className)}
      contentContainerClassName="flex-row items-center gap-1.5"
    >
      {tabs.map(({ key, label }) => {
        const selected = value === key;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(key)}
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5",
              selected
                ? "border border-border/50 bg-muted"
                : "border border-transparent",
            )}
          >
            <Text
              className={cn(
                "text-sm font-medium",
                selected ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
      <View className="w-1" />
    </ScrollView>
  );
}
