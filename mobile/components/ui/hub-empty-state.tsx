import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { LucideIcon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type HubEmptyAction = {
  readonly label: string;
  readonly onPress: () => void;
  readonly icon?: LucideIcon;
  readonly loading?: boolean;
};

/**
 * Plain single-icon graphic for hub empty states: one muted outline
 * glyph, centered — no backdrop, badges, or composite illustration.
 */
export function HubEmptyIcon({
  icon,
}: {
  readonly icon: LucideIcon;
}) {
  return (
    <Icon
      as={icon}
      size={52}
      strokeWidth={1.3}
      className="text-muted-foreground"
      style={{ opacity: 0.55 }}
    />
  );
}

export type HubEmptyStateProps = {
  readonly graphic: ReactNode;
  readonly title: string;
  readonly description: string;
  readonly action?: HubEmptyAction;
  readonly secondaryAction?: HubEmptyAction;
  readonly className?: string;
};

/**
 * Illustrated empty state for top-level mobile hubs (Goals, Jobs, Projects,
 * Wiki, Finances): vector graphic, clear explanation of how the surface works,
 * and direct action buttons.
 */
export function HubEmptyState({
  graphic,
  title,
  description,
  action,
  secondaryAction,
  className,
}: HubEmptyStateProps) {
  return (
    <View
      className={cn("items-center justify-center px-5 pt-4 pb-24", className)}
      style={{ flexGrow: 1 }}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="mb-4 items-center justify-center">{graphic}</View>

      <Text accessibilityRole="header" variant="title" weight="semibold" className="text-center">
        {title}
      </Text>

      <Text
        variant="secondary"
        tone="muted"
        className="mt-1.5 max-w-[310px] text-center leading-5"
      >
        {description}
      </Text>

      {action || secondaryAction ? (
        <View className="mt-6 w-full max-w-[340px] items-center gap-2.5">
          {action ? (
            <Button
              label={action.label}
              loading={action.loading}
              onPress={action.onPress}
              variant="quiet"
              className="w-full"
            />
          ) : null}
          {secondaryAction ? (
            secondaryAction.icon ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={secondaryAction.label}
                disabled={secondaryAction.loading}
                onPress={secondaryAction.onPress}
                className="min-h-11 flex-row items-center justify-center gap-1.5 px-3 py-1.5 active:opacity-70"
              >
                <Icon
                  as={secondaryAction.icon}
                  className="size-3.5 text-muted-foreground"
                />
                <Text variant="secondary" tone="muted">
                  {secondaryAction.label}
                </Text>
              </Pressable>
            ) : (
              <Button
                label={secondaryAction.label}
                loading={secondaryAction.loading}
                onPress={secondaryAction.onPress}
                size="inline"
                variant="quiet"
              />
            )
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
