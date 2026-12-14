import { View } from "react-native";
import { CheckIcon } from "@/components/ui/icons";
import Svg, { Circle } from "react-native-svg";

import { Icon } from "@/components/ui/icon";

/**
 * Trailing project progress mark: dashed empty ring, fractional progress,
 * or green check when every task is resolved.
 */
export function ProjectProgressIcon({
  openIssueCount,
  resolvedIssueCount,
}: {
  readonly openIssueCount: number;
  readonly resolvedIssueCount: number;
}) {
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
        className="size-5 items-center justify-center rounded-full border border-dashed border-muted-foreground/45"
      />
    );
  }

  if (allDone) {
    return (
      <View
        accessibilityLabel={label}
        className="size-5 items-center justify-center rounded-full bg-emerald-500/20"
      >
        <Icon as={CheckIcon} className="size-3.5 text-emerald-600" />
      </View>
    );
  }

  const circumference = Math.PI * 18;
  return (
    <View
      accessibilityLabel={label}
      className="size-5 items-center justify-center rounded-full border-2 border-muted-foreground/20"
    >
      {inMotion ? (
        <Svg width={20} height={20} viewBox="0 0 20 20">
          <Circle
            cx={10}
            cy={10}
            r={9}
            fill="none"
            stroke="#10b981"
            strokeWidth={2}
            strokeDasharray={[circumference, circumference]}
            strokeDashoffset={circumference * openIssueCount / total}
            transform="rotate(-90 10 10)"
          />
        </Svg>
      ) : null}
    </View>
  );
}
