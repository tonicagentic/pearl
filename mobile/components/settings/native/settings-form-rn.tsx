import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";
import { usePearlHairlineBorder } from "@/src/navigation-theme";

import type {
  SettingsButtonProps,
  SettingsFieldProps,
  SettingsFormProps,
  SettingsFormTextProps,
  SettingsLabeledValueProps,
  SettingsPickerProps,
  SettingsSectionProps,
  SettingsSecureFieldProps,
} from "./types";

/**
 * Android / web Profile form host. Uses SheetScaffold + RN fields with the
 * same component API as the iOS SwiftUI Form implementation.
 */
export function SettingsForm({ children, footer }: SettingsFormProps) {
  return <SheetScaffold footer={footer}>{children}</SheetScaffold>;
}

export function SettingsSection({
  title,
  footer,
  children,
}: SettingsSectionProps) {
  const borderColor = usePearlHairlineBorder();
  return (
    <View className="gap-1.5">
      {title ? (
        <Text variant="secondary" className="px-1 uppercase tracking-[0.04em]">
          {title}
        </Text>
      ) : null}
      <View
        className="overflow-hidden rounded-[18px] bg-card"
        style={{ borderWidth: 1, borderColor }}
      >
        {children}
      </View>
      {footer ? <View className="px-1 pt-1">{footer}</View> : null}
    </View>
  );
}

export function SettingsField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
}: SettingsFieldProps) {
  return (
    <FieldRow label={label}>
      <TextField
        variant="plain"
        autoCorrect={false}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={placeholder}
        style={multiline ? { minHeight: 88, height: undefined } : undefined}
        value={value}
      />
    </FieldRow>
  );
}

export function SettingsSecureField({
  label,
  value,
  onChangeText,
  placeholder,
  testID,
}: SettingsSecureFieldProps) {
  return (
    <FieldRow label={label}>
      <TextField
        variant="plain"
        testID={testID}
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        onChangeText={onChangeText}
        placeholder={placeholder}
        secureTextEntry
        // oneTimeCode suppresses iOS “Use Strong Password?” which otherwise
        // sits above the app and blocks Maestro typing into these fields.
        textContentType="oneTimeCode"
        passwordRules=""
        value={value}
      />
    </FieldRow>
  );
}

export function SettingsLabeledValue({
  label,
  value,
}: SettingsLabeledValueProps) {
  return (
    <FieldRow label={label}>
      <Text variant="label" tone="muted" className="py-2">
        {value}
      </Text>
    </FieldRow>
  );
}

export function SettingsButton({
  label,
  onPress,
  disabled: isDisabled,
  destructive,
  hosted: _hosted,
  testID,
}: SettingsButtonProps) {
  const borderColor = usePearlHairlineBorder();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
      className={cn(
        "min-h-11 items-center justify-center overflow-hidden rounded-[18px] bg-card active:opacity-80",
        isDisabled && "opacity-50",
      )}
      style={{ borderWidth: 1, borderColor }}
    >
      <Text
        variant="label"
        weight="semibold"
        tone={destructive ? "destructive" : "default"}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function SettingsPicker({
  label,
  selection,
  options,
  optionItems,
  onSelectionChange,
}: SettingsPickerProps) {
  const primaryForeground = useCSSVariable("--color-primary-foreground") as
    | string
    | undefined;
  const items =
    optionItems ??
    (options ?? []).map((option) => ({ value: option, label: option }));
  return (
    <View className="gap-2 border-b border-border px-4 pt-2.5 pb-3">
      <Text variant="secondary">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {items.map((item) => {
          const active = selection === item.value;
          return (
            <Pressable
              key={item.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={cn(
                "rounded-full border px-3 py-1.5",
                active ? "border-foreground bg-foreground" : "border-border",
              )}
              onPress={() => onSelectionChange(item.value)}
            >
              <Text
                variant="secondary"
                style={
                  active && primaryForeground
                    ? { color: primaryForeground }
                    : undefined
                }
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SettingsFormText({
  children,
  tone = "default",
  accessibilityLabel: a11yLabel,
  testID,
}: SettingsFormTextProps) {
  return (
    <Text
      testID={testID}
      accessibilityLabel={a11yLabel ?? children}
      accessibilityRole={tone === "destructive" ? "alert" : "text"}
      variant="secondary"
      tone={
        tone === "destructive"
          ? "destructive"
          : tone === "secondary"
            ? "muted"
            : "default"
      }
      className="px-1"
    >
      {children}
    </Text>
  );
}

function FieldRow({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <View className="gap-2 border-b border-border px-4 pt-2.5 pb-3">
      <Text variant="secondary">{label}</Text>
      {children}
    </View>
  );
}
