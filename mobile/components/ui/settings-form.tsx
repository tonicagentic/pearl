import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { PillChip } from "@/components/ui/pill-chip";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";
import { usePearlHairlineBorder } from "@/src/navigation-theme";

export type SettingsFormProps = {
  readonly children: ReactNode;
  readonly footer?: ReactNode;
};

export type SettingsSectionProps = {
  readonly title?: string;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
};

export type SettingsFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly placeholder?: string;
  readonly multiline?: boolean;
};

export type SettingsSecureFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly placeholder?: string;
  /** XCTest / Maestro id. */
  readonly testID?: string;
};

export type SettingsButtonProps = {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly destructive?: boolean;
  /** XCTest / Maestro id. */
  readonly testID?: string;
};

export type SettingsPickerOptionItem = {
  readonly value: string;
  readonly label: string;
};

export type SettingsPickerProps = {
  readonly label: string;
  readonly selection: string;
  /** Display === value (Identity-style). Ignored when `optionItems` is set. */
  readonly options?: readonly string[];
  /** Value/label pairs (e.g. filing status codes). */
  readonly optionItems?: readonly SettingsPickerOptionItem[];
  readonly onSelectionChange: (value: string) => void;
};

export type SettingsLabeledValueProps = {
  readonly label: string;
  readonly value: string;
};

export type SettingsFormTextProps = {
  readonly children: string;
  readonly tone?: "default" | "secondary" | "destructive";
  readonly accessibilityLabel?: string;
  readonly testID?: string;
};

/**
 * Profile / Settings form host. Scroll chrome via SheetScaffold; fields live
 * in SettingsSection cards composed from the shared UI kit.
 */
export function SettingsForm({ children, footer }: SettingsFormProps) {
  return <SheetScaffold footer={footer}>{children}</SheetScaffold>;
}

export function SettingsSection({
  title,
  footer,
  children,
}: SettingsSectionProps) {
  return (
    <Section title={title} footer={footer}>
      {children}
    </Section>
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
  const items =
    optionItems ??
    (options ?? []).map((option) => ({ value: option, label: option }));
  return (
    <View className="gap-2 border-b border-border px-4 pt-2.5 pb-3">
      <Text variant="secondary">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {items.map((item) => (
          <PillChip
            key={item.value}
            label={item.label}
            selected={selection === item.value}
            variant="settings"
            onPress={() => onSelectionChange(item.value)}
          />
        ))}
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
