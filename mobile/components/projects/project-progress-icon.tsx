import { View } from "react-native";
import { ActivityIcon, CheckIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";

/**
 * Trailing project progress mark: dashed empty ring, green activity pulse,
 * or green check when every task is resolved.
 */
export function ProjectProgressIcon({
  openIssueCount,
  resolvedIssueCount,
}: {
  readonly openIssueCount: number;
  readonly resolvedIssueCount: number;
}) {
  const muted = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const total = openIssueCount + resolvedIssueCount;
  const allDone = total > 0 && openIssueCount === 0;
  const inMotion = total > 0 && resolvedIssueCount > 0 && openIssueCount > 0;
  const label =
    total === 0
      ? "No tasks yet"
      : allDone
        ? `All ${total} tasks done`
        : `${resolvedIssueCount} of ${total} tasks done`;

  if (total === 0) {
    return (
      <View
        accessibilityLabel={label}
        className="size-6 items-center justify-center rounded-full border border-dashed border-muted-foreground/45"
      />
    );
  }

  if (allDone) {
    return (
      <View
        accessibilityLabel={label}
        className="size-6 items-center justify-center rounded-full bg-emerald-500/20"
      >
        <Icon as={CheckIcon} className="size-3.5 text-emerald-600" />
      </View>
    );
  }

  if (inMotion) {
    return (
      <View
        accessibilityLabel={label}
        className="size-6 items-center justify-center rounded-full bg-emerald-500/20"
      >
        <Icon as={ActivityIcon} className="size-3.5 text-emerald-600" />
      </View>
    );
  }

  // Tasks exist but none resolved yet — empty solid ring.
  return (
    <View
      accessibilityLabel={label}
      className="size-6 items-center justify-center rounded-full border border-muted-foreground/35"
      style={muted ? { borderColor: `${muted}59` } : undefined}
    />
  );
}
