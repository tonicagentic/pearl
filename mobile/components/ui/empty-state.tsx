import { View } from "react-native";
import type { LucideIcon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type EmptyStateAction = {
  readonly label: string;
  readonly onPress: () => void;
  readonly loading?: boolean;
};

export type EmptyStateVariant = "inline" | "hub" | "fullscreen";

export type EmptyStateProps = {
  /** Simple muted copy (kept for backwards compatibility with inline rows). */
  readonly text?: string;
  readonly icon?: LucideIcon;
  readonly title?: string;
  readonly description?: string;
  readonly action?: EmptyStateAction;
  readonly secondaryAction?: EmptyStateAction;
  readonly variant?: EmptyStateVariant;
  readonly className?: string;
};

/**
 * Shared empty-state primitive.
 * - `inline` (default when only `text` is passed): compact muted copy for list rows/tabs.
 * - `hub` / `fullscreen`: centered icon, title, description, and optional CTA buttons.
 */
export function EmptyState({
  text,
  icon,
  title,
  description,
  action,
  secondaryAction,
  variant,
  className,
}: EmptyStateProps) {
  const resolvedVariant: EmptyStateVariant =
    variant ?? (icon || title || action ? "hub" : "inline");

  if (resolvedVariant === "inline") {
    const copy = text ?? description ?? title ?? "";
    return (
      <View className={cn("px-3 py-4", className)}>
        <Text variant="secondary" tone="muted">
          {copy}
        </Text>
        {action ? (
          <View className="mt-3">
            <Button
              label={action.label}
              loading={action.loading}
              onPress={action.onPress}
              size="inline"
              variant="secondary"
            />
          </View>
        ) : null}
      </View>
    );
  }

  const body = description ?? text;

  return (
    <View
      className={cn(
        "items-center justify-center px-8",
        resolvedVariant === "fullscreen" ? "flex-1 py-16" : "py-14",
        className,
      )}
    >
      {icon ? (
        <View className="mb-4 size-14 items-center justify-center rounded-full bg-muted">
          <Icon as={icon} className="size-6 text-foreground" />
        </View>
      ) : null}
      {title ? (
        <Text variant="title" className="mb-1.5 text-center">
          {title}
        </Text>
      ) : null}
      {body ? (
        <Text variant="secondary" tone="muted" className="max-w-[280px] text-center">
          {body}
        </Text>
      ) : null}
      {action || secondaryAction ? (
        <View className="mt-6 flex-row flex-wrap items-center justify-center gap-2.5">
          {action ? (
            <Button
              label={action.label}
              loading={action.loading}
              onPress={action.onPress}
              size="inline"
              variant="secondary"
            />
          ) : null}
          {secondaryAction ? (
            <Button
              label={secondaryAction.label}
              loading={secondaryAction.loading}
              onPress={secondaryAction.onPress}
              size="inline"
              variant="quiet"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
