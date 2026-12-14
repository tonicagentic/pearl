import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { CheckIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import {
  filterProjectIconCatalog,
  resolveProjectMark,
} from "@/components/projects/project-icon-catalog";
import {
  PROJECT_MARK_COLOR_HEX,
  PROJECT_MARK_COLOR_OPTIONS,
} from "@/components/projects/project-mark-colors";
import { Icon } from "@/components/ui/icon";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import type { ProjectLabelColor } from "@/src/projects-client";

export type ProjectIconSelection = {
  readonly iconKey: string;
  readonly color: ProjectLabelColor;
};

/**
 * Bottom sheet to pick a project Lucide icon + color (screenshot-style).
 * Calls onChange as the user selects; parent persists on edit or create.
 */
export function ProjectIconSheet({
  open,
  onClose,
  name,
  iconKey,
  color,
  onChange,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly name: string;
  readonly iconKey: string | null;
  readonly color: ProjectLabelColor | null;
  readonly onChange: (next: ProjectIconSelection) => void;
}) {
  const muted = useCSSVariable("--color-muted") as string | undefined;
  const card = useCSSVariable("--color-card") as string | undefined;

  const resolved = resolveProjectMark({
    name,
    iconKey,
    colorHex: color ? PROJECT_MARK_COLOR_HEX[color] : null,
  });
  const initialColor =
    color ??
    (PROJECT_MARK_COLOR_OPTIONS.find(
      (option) => PROJECT_MARK_COLOR_HEX[option.value] === resolved.color,
    )?.value ?? "orange");

  const [draftIconKey, setDraftIconKey] = useState(resolved.iconKey);
  const [draftColor, setDraftColor] =
    useState<ProjectLabelColor>(initialColor);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    const next = resolveProjectMark({
      name,
      iconKey,
      colorHex: color ? PROJECT_MARK_COLOR_HEX[color] : null,
    });
    setDraftIconKey(next.iconKey);
    setDraftColor(
      color ??
        (PROJECT_MARK_COLOR_OPTIONS.find(
          (option) => PROJECT_MARK_COLOR_HEX[option.value] === next.color,
        )?.value ?? "orange"),
    );
    setQuery("");
  }, [open, name, iconKey, color]);

  const categories = useMemo(
    () => filterProjectIconCatalog(query),
    [query],
  );
  const tint = PROJECT_MARK_COLOR_HEX[draftColor];

  const selectColor = (next: ProjectLabelColor) => {
    setDraftColor(next);
    onChange({ iconKey: draftIconKey, color: next });
  };

  const selectIcon = (nextKey: string) => {
    setDraftIconKey(nextKey);
    onChange({ iconKey: nextKey, color: draftColor });
  };

  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title="Project icon"
      snapPoints={["full"]}
    >
      <View className="gap-3">
        <View
          className="rounded-3xl px-3 py-3"
          style={{ backgroundColor: muted ?? card }}
        >
          <View className="flex-row flex-wrap gap-2">
            {PROJECT_MARK_COLOR_OPTIONS.map((option) => {
              const selected = option.value === draftColor;
              const hex = PROJECT_MARK_COLOR_HEX[option.value];
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected }}
                  onPress={() => selectColor(option.value)}
                  className="h-9 w-[22%] items-center justify-center rounded-full active:opacity-80"
                  style={{ backgroundColor: hex }}
                >
                  {selected ? (
                    <Icon as={CheckIcon} className="size-4 text-white" />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          className="rounded-3xl px-3 pb-3 pt-2"
          style={{ backgroundColor: muted ?? card }}
        >
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Search icons…"
            containerClassName="mb-3 bg-background/80"
          />
          {categories.map((category) => (
            <View key={category.id} className="mb-4">
              <SectionLabel className="mb-2 px-1">
                {category.label}
              </SectionLabel>
              <View className="flex-row flex-wrap">
                {category.icons.map((entry) => {
                  const Glyph = entry.icon;
                  const selected = entry.key === draftIconKey;
                  return (
                    <Pressable
                      key={entry.key}
                      accessibilityRole="button"
                      accessibilityLabel={entry.key}
                      accessibilityState={{ selected }}
                      onPress={() => selectIcon(entry.key)}
                      className="mb-1 w-1/6 items-center py-2.5 active:opacity-70"
                    >
                      <View
                        className="size-10 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: selected ? `${tint}33` : "transparent",
                        }}
                      >
                        <Glyph color={tint} size={22} strokeWidth={2} />
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
          {categories.length === 0 ? (
            <Text variant="secondary" className="px-1 py-6 text-center">
              No icons match.
            </Text>
          ) : null}
        </View>
      </View>
    </PlatformSheet>
  );
}
