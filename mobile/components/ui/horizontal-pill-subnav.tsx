import { ScrollView, View } from "react-native";

import {
  PillChip,
  type PillChipSize,
} from "@/components/ui/pill-chip";
import { cn } from "@/lib/utils";

export type PillSubnavTab<T extends string = string> = {
  readonly key: T;
  readonly label: string;
};

/** Shared horizontal pill tabs (Finances / Track / Goal / Project / Library). */
export function HorizontalPillSubnav<T extends string>({
  tabs,
  value,
  onChange,
  className,
  size = "default",
}: {
  readonly tabs: readonly PillSubnavTab<T>[];
  readonly value: T;
  readonly onChange: (key: T) => void;
  readonly className?: string;
  readonly size?: PillChipSize;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className={cn("mb-3", className)}
      contentContainerClassName="flex-row items-center gap-1.5"
    >
      {tabs.map(({ key, label }) => (
        <PillChip
          key={key}
          label={label}
          selected={value === key}
          size={size}
          onPress={() => onChange(key)}
        />
      ))}
      <View className="w-1" />
    </ScrollView>
  );
}
