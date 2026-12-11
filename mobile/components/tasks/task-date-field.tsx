import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/ui/text";
import { usePearlScreenBackground } from "@/src/navigation-theme";

function formatDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Due / review / start / target date chip with a native sheet or dialog picker. */
export function TaskDateField({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const selected = value ? new Date(`${value}T12:00:00`) : new Date();
  const close = () => setOpen(false);

  return (
    <View className="flex-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} date, ${value || "none"}`}
        className="min-h-12 justify-center rounded-2xl bg-muted/50 px-3"
        onPress={() => setOpen(true)}
      >
        <Text variant="caption">{label}</Text>
        <Text variant="body" className="mt-0.5">
          {value || "None"}
        </Text>
      </Pressable>

      {Platform.OS === "android" && open ? (
        <DateTimePicker
          value={selected}
          mode="date"
          display="default"
          presentation="dialog"
          onValueChange={(_event, date) => {
            onChange(formatDay(date));
            setOpen(false);
          }}
          onDismiss={close}
        />
      ) : null}

      {Platform.OS === "ios" ? (
        <BottomSheet
          isPresented={open}
          onDismiss={close}
          snapPoints={[{ fraction: 0.6 }]}
          containerColor={backgroundColor}
          contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
        >
          <RNHostView>
            <View
              className="px-4 pt-1"
              style={{ paddingBottom: Math.max(insets.bottom, 16) }}
            >
              <View className="mb-2 flex-row items-center justify-between">
                <Pressable
                  accessibilityRole="button"
                  className="min-h-11 justify-center px-1"
                  onPress={() => {
                    onChange("");
                    close();
                  }}
                >
                  <Text>Clear</Text>
                </Pressable>
                <Text variant="title">{label}</Text>
                <Pressable
                  accessibilityRole="button"
                  className="min-h-11 justify-center px-1"
                  onPress={close}
                >
                  <Text weight="medium">Done</Text>
                </Pressable>
              </View>
              <DateTimePicker
                value={selected}
                mode="date"
                display="inline"
                onValueChange={(_event, date) => {
                  onChange(formatDay(date));
                }}
              />
            </View>
          </RNHostView>
        </BottomSheet>
      ) : null}
    </View>
  );
}
