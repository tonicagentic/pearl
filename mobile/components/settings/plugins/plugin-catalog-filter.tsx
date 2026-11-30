import { SearchField } from "@/components/ui/text-field";

export function CatalogFilter({
  value,
  onChange,
  placeholder,
}: {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly placeholder: string;
}) {
  return (
    <SearchField
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
    />
  );
}
