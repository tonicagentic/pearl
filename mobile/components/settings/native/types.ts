import type { ReactNode } from "react";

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
  readonly variant?: "bordered" | "plain" | "borderedProminent";
  /** Wrap in Host for use outside SettingsForm (SheetScaffold list screens). */
  readonly hosted?: boolean;
  /** XCTest / Maestro id (maps to SwiftUI accessibilityIdentifier on iOS). */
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
