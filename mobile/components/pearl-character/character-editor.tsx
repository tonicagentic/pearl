import { useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";

import { PearlCharacter } from "@/components/pearl-character/pearl-character";
import { usePearlCharacter } from "@/components/pearl-character/provider";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { CheckIcon } from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { colors, headwear, personalities } from "@/lib/pearl-character/config";
import {
  categories, colorNames, compactCategory, label, motionHint, useCharacterEditor,
  type Category, type EditorActions,
} from "@/lib/pearl-character/use-character-editor";
import { cn } from "@/lib/utils";

function Choices<T extends string>({
  title, values, selected, select,
}: {
  title: string;
  values: readonly T[];
  selected: T;
  select: (value: T) => void;
}) {
  return (
    <View className="gap-2">
      <Text variant="detail" weight="medium">{title}</Text>
      <View className="flex-row flex-wrap gap-2">
        {values.map((value) => (
          <Pressable
            key={value}
            accessibilityLabel={`${title}: ${label(value)}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected === value }}
            className={cn(
              "min-h-11 justify-center rounded-full border px-4 active:opacity-70",
              selected === value ? "border-foreground bg-foreground" : "border-border",
            )}
            onPress={() => select(value)}
          >
            <Text weight="medium" className={selected === value ? "text-background" : ""}>
              {label(value)}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function CategoryTabs({ category, select }: { category: Category; select: (value: Category) => void }) {
  const { width } = useWindowDimensions();
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef<Partial<Record<Category, number>>>({});
  return (
    <ScrollView
      ref={strip}
      horizontal
      accessibilityRole="tablist"
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerClassName="grow gap-1 px-1 py-1"
      className="rounded-2xl bg-muted"
    >
      {categories.map((name) => (
        <Pressable
          key={name}
          accessibilityRole="tab"
          accessibilityLabel={name}
          accessibilityState={{ selected: name === category }}
          onLayout={({ nativeEvent }) => { positions.current[name] = nativeEvent.layout.x; }}
          onPress={() => {
            select(name);
            strip.current?.scrollTo({ x: Math.max(0, (positions.current[name] ?? 0) - 88) });
          }}
          className={cn(
            "min-h-11 grow items-center justify-center rounded-xl px-1.5 active:opacity-70",
            name === category && "bg-background",
          )}
        >
          <Text variant="detail" tone={name === category ? "default" : "muted"} weight="medium">
            {width < 500 ? compactCategory[name] : name}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function CharacterEditor(actions: EditorActions) {
  const source = usePearlCharacter();
  return <Editor key={source.seed} source={source} {...actions} />;
}

function Editor({
  source, ...actions
}: EditorActions & { source: ReturnType<typeof usePearlCharacter> }) {
  const { draft, update, reset, submit, busy, unavailable, saveDisabled, error } =
    useCharacterEditor(source, actions);
  const [category, setCategory] = useState<Category>("Color");
  const { width, height } = useWindowDimensions();
  const compact = height < 500;
  const size = Math.floor(Math.min(288, width - 48, compact ? height * 0.38 : height * 0.31));
  return (
    <View className="w-full max-w-[520px] flex-1 self-center gap-3 px-5 pb-3">
      {actions.onboarding && (
        <Text accessibilityRole="header" variant={compact ? "title" : "display"} className="text-center tracking-tight">
          Make Pearl yours.
        </Text>
      )}
      {unavailable ? (
        <View className="flex-1 items-center justify-center gap-3">
          {source.loading ? <ActivityIndicator accessibilityLabel="Loading Pearl" /> : (
            <>
              <Text accessibilityRole="alert" tone="destructive">{source.error}</Text>
              <Button label="Try again" variant="secondary" onPress={source.refresh} />
            </>
          )}
        </View>
      ) : (
        <View className={cn("flex-1 gap-4", compact && "flex-row items-center")}>
          <View className="items-center">
            <PearlCharacter character={draft} size={size} interactive />
            {!compact && <Text variant="secondary">Drag to turn · Tap to react</Text>}
          </View>
          <View className="flex-1 gap-2" pointerEvents={busy ? "none" : "auto"}>
            <CategoryTabs category={category} select={setCategory} />
            <ScrollView key={category} contentContainerClassName="gap-4 py-3" style={{ flex: 1 }}>
              {category === "Color" && (
                <View className="items-center gap-3">
                  <View className="flex-row flex-wrap justify-center gap-1">
                    {colorNames.map((color) => (
                      <Pressable
                        key={color}
                        accessibilityRole="radio"
                        accessibilityLabel={label(color)}
                        accessibilityState={{ checked: draft.color === color }}
                        className={cn(
                          "size-11 rounded-full border-2 p-0.5 active:opacity-70",
                          draft.color === color ? "border-foreground" : "border-transparent",
                        )}
                        onPress={() => update({ color })}
                      >
                        <View
                          className="flex-1 items-center justify-center rounded-full"
                          style={{ backgroundColor: colors[color] }}
                        >
                          {draft.color === color && <Icon as={CheckIcon} className="size-5 text-zinc-900" />}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                  <Text variant="detail" weight="medium">{label(draft.color)}</Text>
                </View>
              )}
              {category === "Accessories" && (
                <>
                  <Choices title="Headwear" values={headwear} selected={draft.headwear} select={(value) => update({ headwear: value })} />
                  <Choices title="Glasses" values={["none", "round"] as const} selected={draft.glasses ? "round" : "none"} select={(value) => update({ glasses: value === "round" })} />
                </>
              )}
              {category === "Personality" && (
                <>
                  <Choices title="Personality" values={personalities} selected={draft.personality} select={(personality) => update({ personality })} />
                  <Text tone="muted">{motionHint}</Text>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      )}
      {error && <Text accessibilityRole="alert" tone="destructive" className="text-center">{error}</Text>}
      <View className="flex-row flex-wrap items-center justify-between gap-1 border-t border-border pt-3">
        <Button label="Reset" size="inline" variant="ghost" className="px-3" disabled={busy || unavailable} onPress={reset} />
        <Button
          testID={actions.onboarding ? "e2e-onboarding-character-skip" : undefined}
          label={actions.onboarding ? "Skip" : "Cancel"}
          size="inline"
          variant="ghost"
          className="px-3"
          disabled={busy}
          onPress={actions.onCancel}
        />
        <Button
          testID={actions.onboarding ? "e2e-onboarding-character-continue" : undefined}
          label={actions.onboarding ? "Continue" : "Save"}
          size="inline"
          className="min-w-24"
          loading={busy}
          loadingLabel="Saving…"
          disabled={saveDisabled}
          onPress={() => void submit()}
        />
      </View>
    </View>
  );
}
