import { DateTimePicker, Host } from "@expo/ui/jetpack-compose";
import { useCSSVariable } from "uniwind";

type BirthdayPickerProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
};

const earliestBirthday = new Date(1900, 0, 1);

export function BirthdayPicker({ value, onChange }: BirthdayPickerProps) {
  const tint = useCSSVariable("--color-primary") as string | undefined;

  return (
    <Host style={{ height: 440 }}>
      <DateTimePicker
        initialDate={value || "1990-01-01"}
        displayedComponents="date"
        color={tint}
        showTitle={false}
        selectableDates={{ start: earliestBirthday, end: new Date() }}
        onDateSelected={(date) => {
          if (date) onChange(formatBirthday(date));
        }}
      />
    </Host>
  );
}

function formatBirthday(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
