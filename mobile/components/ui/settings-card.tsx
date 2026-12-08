import type { ReactNode } from "react";
import { View } from "react-native";

import { usePearlHairlineBorder } from "@/src/navigation-theme";

/** Grouped card chrome used by Settings and plugin lists. */
export function SettingsCard({ children }: { readonly children: ReactNode }) {
  const borderColor = usePearlHairlineBorder();
  return (
    <View
      className="overflow-hidden rounded-[18px] bg-card"
      style={{ borderWidth: 1, borderColor }}
    >
      {children}
    </View>
  );
}
