import { useColorScheme } from "react-native";
import { DatePicker, Host } from "@expo/ui/swift-ui";
import {
  datePickerStyle,
  labelsHidden,
} from "@expo/ui/swift-ui/modifiers";
import { useCSSVariable } from "uniwind";

type BirthdayPickerProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
};

const earliestBirthday = new Date(1900, 0, 1);

export function BirthdayPicker({ value, onChange }: BirthdayPickerProps) {
  const colorScheme = useColorScheme();
  const tint = useCSSVariable("--color-primary") as string | undefined;

  return (
    <Host
      colorScheme={colorScheme === "light" ? "light" : "dark"}
      seedColor={tint}
      style={{ height: 216 }}
    >
      <DatePicker
        title="Birthday"
        selection={parseBirthday(value)}
        range={{ start: earliestBirthday, end: new Date() }}
        displayedComponents={["date"]}
        onDateChange={(date) => onChange(formatBirthday(date))}
        modifiers={[datePickerStyle("wheel"), labelsHidden()]}
      />
    </Host>
  );
}

function parseBirthday(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return new Date(1990, 0, 1);
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
}

function formatBirthday(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
