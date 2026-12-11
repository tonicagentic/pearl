import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type HubEmptyPoint = {
  readonly icon: LucideIcon;
  readonly text: string;
};

export type HubEmptyAction = {
  readonly label: string;
  readonly onPress: () => void;
  readonly icon?: LucideIcon;
  readonly loading?: boolean;
};

export type HubEmptyStateProps = {
  readonly graphic: ReactNode;
  readonly title: string;
  readonly description: string;
  readonly points: readonly HubEmptyPoint[];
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
  points,
  action,
  secondaryAction,
  className,
}: HubEmptyStateProps) {
  return (
    <View className={cn("items-center px-5 py-8", className)}>
      <View className="mb-4 items-center justify-center">{graphic}</View>

      <Text variant="title" weight="semibold" className="text-center">
        {title}
      </Text>

      <Text
        variant="secondary"
        tone="muted"
        className="mt-1.5 max-w-[310px] text-center leading-5"
      >
        {description}
      </Text>

      {points.length > 0 ? (
        <View className="mt-5 w-full max-w-[340px] gap-3 rounded-2xl border border-border/60 bg-card px-4 py-3.5">
          {points.map((point, index) => (
            <View
              key={`${point.text}-${index}`}
              className="flex-row items-center gap-3"
            >
              <View className="size-7 shrink-0 items-center justify-center rounded-full bg-muted">
                <Icon as={point.icon} className="size-3.5 text-foreground" />
              </View>
              <Text
                variant="secondary"
                className="min-w-0 flex-1 leading-[19px]"
              >
                {point.text}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {action || secondaryAction ? (
        <View className="mt-6 w-full max-w-[340px] items-center gap-2.5">
          {action ? (
            <Button
              label={action.label}
              loading={action.loading}
              onPress={action.onPress}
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
                className="min-h-10 flex-row items-center justify-center gap-1.5 px-3 py-1.5 active:opacity-70"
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
