import type { ReactNode } from "react";
import { View } from "react-native";

import { PlatformSheet } from "@/components/ui/platform-sheet";

/**
 * Form sheet for editing a settings value. iOS uses the system BottomSheet;
 * Android uses a formSheet Modal — via PlatformSheet.
 */
export function SettingsEditSheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title={title}
      snapPoints={["half", "full"]}
    >
      <View className="gap-3">
        {children}
        {footer}
      </View>
    </PlatformSheet>
  );
}
