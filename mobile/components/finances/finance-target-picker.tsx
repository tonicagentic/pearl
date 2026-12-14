import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";

export function FinanceTargetPicker({
  label, options, value, onChange, emptyLabel = "No change",
}: {
  label: string;
  options: { id: string; name: string; groupName?: string }[];
  value: string;
  onChange: (value: string) => void;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const selected = options.find((option) => option.id === value);
  const select = (id: string) => {
    onChange(id);
    setOpen(false);
    setFilter("");
  };
  return (
    <View className="rounded-xl border border-border px-3">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={{ paddingVertical: 12 }}
        onPress={() => setOpen(!open)}
      >
        <Text variant="detail">
          {label} · {selected ? [selected.groupName, selected.name].filter(Boolean).join(" / ") : emptyLabel} {open ? "▴" : "▾"}
        </Text>
      </Pressable>
      {open ? (
        <View>
          {options.length > 8 ? (
            <TextField size="compact" placeholder={`Filter ${label.toLowerCase()}`} value={filter} onChangeText={setFilter} />
          ) : null}
          <Pressable onPress={() => select("")} style={{ paddingVertical: 12 }}>
            <Text variant="secondary">{emptyLabel}</Text>
          </Pressable>
          {options.map(({ id, name, groupName }) => {
            const title = [groupName, name].filter(Boolean).join(" / ");
            if (!title.toLowerCase().includes(filter.trim().toLowerCase())) return null;
            return (
              <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: id === value }}
                onPress={() => select(id)} style={{ paddingVertical: 12 }}>
                <Text variant="detail">{id === value ? "✓ " : ""}{title}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
