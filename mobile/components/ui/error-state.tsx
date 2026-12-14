import { View } from "react-native";
import {
  AlertCircleIcon,
  SearchXIcon,
  WifiOffIcon,
  type LucideIcon,
} from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type ErrorStateVariant = "error" | "not-found" | "offline";

const DEFAULTS: Record<
  ErrorStateVariant,
  { readonly icon: LucideIcon; readonly title: string; readonly message: string }
> = {
  error: {
    icon: AlertCircleIcon,
    title: "Something went wrong",
    message: "We couldn't load this right now.",
  },
  "not-found": {
    icon: SearchXIcon,
    title: "Not found",
    message: "This item may have been deleted or moved.",
  },
  offline: {
    icon: WifiOffIcon,
    title: "You're offline",
    message: "Connect to the internet to load this for the first time.",
  },
};

export type ErrorStateProps = {
  readonly variant?: ErrorStateVariant;
  readonly title?: string;
  readonly message?: string;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
  readonly retrying?: boolean;
  readonly onBack?: () => void;
  readonly backLabel?: string;
  readonly compact?: boolean;
  readonly className?: string;
};

/** Standardized failure / not-found / offline-empty screen or card state. */
export function ErrorState({
  variant = "error",
  title,
  message,
  onRetry,
  retryLabel = "Try again",
  retrying = false,
  onBack,
  backLabel = "Go back",
  compact = false,
  className,
}: ErrorStateProps) {
  const defaults = DEFAULTS[variant];
  const resolvedTitle = title ?? defaults.title;
  const resolvedMessage = message ?? defaults.message;

  return (
    <View
      className={cn(
        "items-center justify-center px-6",
        compact
          ? "rounded-2xl bg-muted/40 py-8"
          : "flex-1 py-16",
        className,
      )}
    >
      <View
        className={cn(
          "mb-4 size-14 items-center justify-center rounded-full",
          variant === "error" ? "bg-destructive/10" : "bg-muted",
        )}
      >
        <Icon
          as={defaults.icon}
          className={cn(
            "size-6",
            variant === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        />
      </View>
      <Text
        accessibilityRole={variant === "error" ? "alert" : undefined}
        variant="label"
        weight="semibold"
        className="mb-1 text-center"
      >
        {resolvedTitle}
      </Text>
      <Text
        variant="secondary"
        tone={variant === "error" ? "destructive" : "muted"}
        className="max-w-[280px] text-center"
      >
        {resolvedMessage}
      </Text>
      {onRetry || onBack ? (
        <View className="mt-5 flex-row flex-wrap items-center justify-center gap-2.5">
          {onRetry ? (
            <Button
              label={retryLabel}
              loading={retrying}
              onPress={onRetry}
              size="inline"
              variant="secondary"
            />
          ) : null}
          {onBack ? (
            <Button
              label={backLabel}
              onPress={onBack}
              size="inline"
              variant="quiet"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
