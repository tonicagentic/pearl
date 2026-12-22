import { SettingsField } from "@/components/ui/settings-form";

type BirthdayPickerProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
};

export function BirthdayPicker({ value, onChange }: BirthdayPickerProps) {
  return (
    <SettingsField
      label="Birthday"
      onChangeText={onChange}
      placeholder="YYYY-MM-DD"
      value={value}
    />
  );
}
