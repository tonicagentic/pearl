import { View } from "react-native";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type BadgeTone =
  | "default"
  | "muted"
  | "success"
  | "warning"
  | "destructive";

/** Compact status / label pill backed by semantic design tokens. */
export function Badge({
  label,
  tone = "muted",
  className,
}: {
  readonly label: string;
  readonly tone?: BadgeTone;
  readonly className?: string;
}) {
  const successColor = useCSSVariable("--color-success") as string | undefined;
  const warningColor = useCSSVariable("--color-warning") as string | undefined;
  const destructiveColor = useCSSVariable("--color-destructive") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const mutedFg = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const textColor =
    tone === "success"
      ? successColor
      : tone === "warning"
        ? warningColor
        : tone === "destructive"
          ? destructiveColor
          : tone === "default"
            ? foregroundColor
            : mutedFg;

  return (
    <View
      className={cn(
        "self-start rounded-full px-2.5 py-0.5",
        tone === "destructive" ? "bg-destructive/10" : "bg-muted",
        className,
      )}
    >
      <Text variant="caption" weight="medium" style={{ color: textColor }}>
        {label}
      </Text>
    </View>
  );
}
