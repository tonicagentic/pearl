import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";

export function FinanceTargetPicker({
  label, options, value, onChange, emptyLabel = "No change", disabled, allowEmpty = true,
}: {
  label: string;
  options: readonly { id: string; name: string; groupName?: string }[];
  value: string;
  onChange: (value: string) => void;
  emptyLabel?: string;
  disabled?: boolean;
  allowEmpty?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const selected = options.find((option) => option.id === value);
  const select = (id: string) => {
    onChange(id);
    setOpen(false);
    setFilter("");
  };
  const query = filter.trim().toLowerCase();
  const shown = options.filter(({ name, groupName }) =>
    `${groupName ?? ""} ${name}`.toLowerCase().includes(query));
  const current = selected ? selected.name : emptyLabel;
  const option = (id: string, name: string, groupName?: string) => (
    <Pressable key={id || "empty"} accessibilityRole="radio" accessibilityLabel={name}
      accessibilityState={{ checked: id === value }} onPress={() => select(id)}
      className="min-h-11 flex-row items-center gap-2 px-3 py-2 active:bg-muted/60">
      <View className="min-w-0 flex-1">
        <Text variant="detail" numberOfLines={1}>{name}</Text>
        {groupName ? <Text variant="caption" numberOfLines={1}>{groupName}</Text> : null}
      </View>
      {id === value ? <Icon as={CheckIcon} size={16} className="text-foreground" /> : null}
    </Pressable>
  );
  return (
    <View className="gap-1.5">
      <Text variant="caption" weight="medium" className="px-0.5">{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${current}`}
        accessibilityState={{ expanded: open, disabled: !!disabled }}
        disabled={disabled}
        onPress={() => setOpen(!open)}
        className={cn("min-h-11 flex-row items-center gap-2 rounded-xl border border-border bg-muted px-3",
          disabled && "opacity-50")}
      >
        <Text variant="detail" tone={selected ? "default" : "muted"} className="min-w-0 flex-1" numberOfLines={1}>
          {current}
        </Text>
        <Icon as={open ? ChevronUpIcon : ChevronDownIcon} size={16} className="text-muted-foreground" />
      </Pressable>
      {open ? (
        <View className="overflow-hidden rounded-xl border border-border bg-card">
          {options.length > 8 ? (
            <View className="p-2">
              <SearchField placeholder={`Search ${label.toLowerCase()}`} accessibilityLabel={`Search ${label.toLowerCase()}`}
                value={filter} onChangeText={setFilter} />
            </View>
          ) : null}
          <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {allowEmpty && !query ? option("", emptyLabel) : null}
            {shown.map(({ id, name, groupName }) => option(id, name, groupName))}
            {!shown.length ? <Text variant="secondary" className="p-3">No matches.</Text> : null}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
