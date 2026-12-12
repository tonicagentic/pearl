import type { ReactNode } from "react";
import { View } from "react-native";

import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";

/**
 * Titled settings-style section: muted label + SettingsCard body.
 * Matches Plugins list section chrome. Title and footer are optional for
 * form hosts that reuse the same card shell without a heading.
 */
export function Section({
  title,
  footer,
  children,
}: {
  readonly title?: string;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <View className="gap-1.5">
      {title ? (
        <Text variant="secondary" weight="medium" className="px-1">
          {title}
        </Text>
      ) : null}
      <SettingsCard>{children}</SettingsCard>
      {footer ? (
        <View className="px-1 pt-1">
          {typeof footer === "string" ? (
            <Text variant="secondary" tone="muted">
              {footer}
            </Text>
          ) : (
            footer
          )}
        </View>
      ) : null}
    </View>
  );
}
