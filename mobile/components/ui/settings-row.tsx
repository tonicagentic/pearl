import type { ReactNode } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { ChevronRightIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";

/** Row inside a SettingsCard (icon + label + optional detail/trailing). */
export function SettingsRow({
  icon,
  label,
  detail,
  detailAccent,
  labelDestructive,
  trailing,
  onPress,
  showSeparator,
  testID,
  accessibilityLabel,
  iconClassName,
}: {
  readonly icon?: ReactNode;
  readonly label: string;
  readonly detail?: string;
  readonly detailAccent?: boolean;
  readonly labelDestructive?: boolean;
  readonly trailing?: ReactNode;
  readonly onPress?: () => void;
  readonly showSeparator?: boolean;
  readonly testID?: string;
  readonly accessibilityLabel?: string;
  readonly iconClassName?: string;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stack = detail && (fontScale > 1.15 || (label.length + detail.length) * 8 > width - 128);
  const rowContent = (
    <>
      {icon ? (
        <View
          className={
            iconClassName ?? "size-6 items-center justify-center"
          }
        >
          {icon}
        </View>
      ) : null}
      <View className={stack ? "min-w-0 flex-1 gap-0.5" : "min-w-0 flex-1 flex-row items-center gap-2"}>
        <Text
          variant="label"
          tone={labelDestructive ? "destructive" : "default"}
          className={stack ? undefined : "min-w-0 flex-1"}
        >
          {label}
        </Text>
        {detail ? (
          <Text
            variant={stack ? "secondary" : "body"}
            tone={detailAccent ? "primary" : "muted"}
            className={stack ? undefined : "max-w-[55%] text-right"}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing}
      {onPress && !trailing && !labelDestructive ? (
        <Icon as={ChevronRightIcon} size={16} className="text-muted-foreground" />
      ) : null}
    </>
  );
  return (
    <View>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityValue={detail ? { text: detail } : undefined}
          className="active:bg-muted/80"
          onPress={onPress}
          style={styles.row}
          testID={testID}
        >
          {rowContent}
        </Pressable>
      ) : (
        <View style={styles.row}>{rowContent}</View>
      )}
      {showSeparator ? (
        <View
          className={
            icon ? "ml-[50px] h-px bg-border" : "ml-3.5 h-px bg-border"
          }
          style={styles.separatorHairline}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  separatorHairline: {
    height: StyleSheet.hairlineWidth,
  },
});
