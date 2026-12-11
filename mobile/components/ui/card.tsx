import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { cn } from "@/lib/utils";
import { usePearlHairlineBorder } from "@/src/navigation-theme";

/** Shared elevated hairline surface used by settings, hubs, and detail cards. */
export function Card({
  children,
  className,
  style,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const borderColor = usePearlHairlineBorder();
  return (
    <View
      className={cn("overflow-hidden rounded-[18px] bg-card", className)}
      style={[{ borderWidth: 1, borderColor }, style]}
    >
      {children}
    </View>
  );
}
