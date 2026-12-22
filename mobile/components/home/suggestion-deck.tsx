import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import {
  BOOT_DECK_RISE_PX,
  bootFadeEnter,
  useMotion,
} from "@/components/assistant-ui/elements/surfaces";
import {
  BOOT_DECK_DELAY_MS,
  useBootEntrance,
} from "@/components/shell/boot-entrance";
import { setSuggestionDeckChrome } from "@/components/home/suggestion-deck-chrome";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass";
import { Text } from "@/components/ui/text";
import { usePearlHairlineBorder } from "@/src/navigation-theme";

export type SuggestionItem = {
  readonly id: string;
  readonly emoji: string;
  readonly title: string;
  readonly body: string;
  readonly cta: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
};

const COMPACT_HEIGHT = 64;
const GAP = 12;
const STACK_OFFSET = 12;
const CARD_RADIUS = 24;
const EXPAND_FALLBACK = 188;

const EXPAND_SPRING = {
  damping: 26,
  stiffness: 220,
  mass: 0.85,
} as const;

function measuredHeight(value: number | undefined): number {
  "worklet";
  return value && value > 0 ? value : EXPAND_FALLBACK;
}

function expandedOffset(index: number, heights: readonly number[]): number {
  "worklet";
  let y = 0;
  for (let i = 0; i < index; i += 1) {
    y += measuredHeight(heights[i]) + GAP;
  }
  return y;
}

function expandedTotal(count: number, heights: readonly number[]): number {
  "worklet";
  if (count === 0) return 0;
  return expandedOffset(count - 1, heights) + measuredHeight(heights[count - 1]);
}

function collapsedStackHeight(count: number): number {
  "worklet";
  return COMPACT_HEIGHT + STACK_OFFSET * Math.min(1, Math.max(0, count - 1));
}

function cardOpacity(index: number, progress: number): number {
  "worklet";
  if (index === 0) return 1;
  if (index === 1) {
    return interpolate(
      progress,
      [0, 0.2, 1],
      [0.72, 0.78, 1],
      Extrapolation.CLAMP,
    );
  }
  return interpolate(
    progress,
    [0, 0.28, 1],
    [0, 0, 1],
    Extrapolation.CLAMP,
  );
}

function SuggestionCard({
  item,
  index,
  count,
  progress,
  expanded,
  height,
  heights,
}: {
  readonly item: SuggestionItem;
  readonly index: number;
  readonly count: number;
  readonly progress: SharedValue<number>;
  readonly expanded: boolean;
  readonly height: number;
  readonly heights: readonly number[];
}) {
  const hairline = usePearlHairlineBorder();
  const cardStyle = useAnimatedStyle(() => {
    const p = progress.value;
    // At rest, only one backing card peeks out. Deeper suggestions stay
    // co-located and invisible until the deck starts expanding.
    const collapsedY = Math.min(index, 1) * STACK_OFFSET;
    const openY = expandedOffset(index, heights);
    const openH = measuredHeight(height);
    return {
      zIndex: count - index,
      height: interpolate(
        p,
        [0, 1],
        [COMPACT_HEIGHT, openH],
        Extrapolation.CLAMP,
      ),
      opacity: cardOpacity(index, p),
      transform: [
        {
          translateY: interpolate(
            p,
            [0, 1],
            [collapsedY, openY],
            Extrapolation.CLAMP,
          ),
        },
        {
          scale: interpolate(
            p,
            [0, 1],
            [index === 0 ? 1 : 0.97, 1],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  }, [count, height, heights, index]);

  const bodyStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.value,
      [0, 0.25, 0.7],
      [index === 0 ? 1 : 0, index === 0 ? 1 : 0.4, 1],
      Extrapolation.CLAMP,
    ),
  }));

  const contentStyle = useAnimatedStyle(() => ({
    opacity:
      index === 0
        ? 1
        : interpolate(
            progress.value,
            [0, 0.3, 1],
            [0, 0, 1],
            Extrapolation.CLAMP,
          ),
    paddingHorizontal: 18,
    paddingTop: interpolate(
      progress.value,
      [0, 1],
      [12, 16],
      Extrapolation.CLAMP,
    ),
    paddingBottom: interpolate(
      progress.value,
      [0, 1],
      [12, 16],
      Extrapolation.CLAMP,
    ),
  }));

  const ctaStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.55, 1], [0, 1], Extrapolation.CLAMP),
  }));

  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute left-0 right-0 overflow-hidden"
      style={[styles.card, cardStyle]}
    >
      <LiquidGlassSurface style={styles.cardSurface} />
      <View
        pointerEvents="none"
        style={[
          styles.cardRim,
          {
            borderColor: hairline,
          },
        ]}
      />
      <Animated.View
        collapsable={false}
        style={contentStyle}
      >
        <View className="flex-row items-start gap-3">
          <Text
            className="text-[28px] leading-[32px]"
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            {item.emoji}
          </Text>
          <View className="min-w-0 flex-1">
            <Text
              variant={expanded ? "label" : "detail"}
              weight="semibold"
              numberOfLines={expanded ? 2 : 1}
            >
              {item.title}
            </Text>
            <Animated.View style={bodyStyle}>
              <Text
                variant={expanded ? "body" : "secondary"}
                tone={expanded ? "muted" : "default"}
                numberOfLines={expanded ? undefined : 1}
                className={
                  expanded ? "mt-0.5" : "mt-0.5 text-foreground/75"
                }
              >
                {item.body}
              </Text>
            </Animated.View>
          </View>
        </View>
        <Animated.View
          style={ctaStyle}
          pointerEvents={expanded ? "auto" : "none"}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.cta}
            accessibilityState={{ disabled: Boolean(item.disabled) }}
            accessible={expanded}
            disabled={!expanded || item.disabled}
            onPress={() => {
              if (!expanded || item.disabled) return;
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
                () => {},
              );
              item.onPress();
            }}
            className="mt-4 min-h-11 items-center justify-center rounded-full border-border active:bg-muted/50"
            style={styles.cta}
          >
            <Text variant="detail" weight="medium">
              {item.cta}
            </Text>
          </Pressable>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Compact stacked suggestion that springs into a scrollable card list.
 * One tree, progress 0→1 — not a fade swap between layouts.
 */
export function SuggestionDeck({
  items,
  hidden = false,
  paddingTop,
  bottomInset,
  header,
}: {
  readonly items: readonly SuggestionItem[];
  readonly hidden?: boolean;
  readonly paddingTop: number;
  readonly bottomInset: number;
  readonly header?: ReactNode;
}) {
  const motion = useMotion();
  const boot = useBootEntrance();
  const progress = useSharedValue(0);
  const [expanded, setExpanded] = useState(false);
  const [heights, setHeights] = useState<number[]>(() => items.map(() => 0));

  useEffect(() => {
    setHeights((current) => {
      if (current.length === items.length) return current;
      return items.map((_, index) => current[index] ?? 0);
    });
  }, [items]);

  useEffect(() => {
    if (!hidden) return;
    progress.value = 0;
    setExpanded(false);
  }, [hidden, progress]);

  const setMeasuredHeight = useCallback((index: number, next: number) => {
    if (!(next > 0)) return;
    setHeights((current) => {
      if (current[index] === next) return current;
      const copy = current.slice();
      copy[index] = next;
      return copy;
    });
  }, []);

  const animateTo = useCallback(
    (open: boolean) => {
      setExpanded(open);
      const target = open ? 1 : 0;
      if (!motion) {
        progress.value = target;
        return;
      }
      progress.value = withSpring(target, EXPAND_SPRING);
    },
    [motion, progress],
  );

  const expand = useCallback(() => {
    if (hidden || items.length === 0 || expanded) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    animateTo(true);
  }, [animateTo, expanded, hidden, items.length]);

  const collapse = useCallback(() => {
    if (!expanded) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    animateTo(false);
  }, [animateTo, expanded]);

  useEffect(() => {
    setSuggestionDeckChrome({ expanded, collapse });
    return () => setSuggestionDeckChrome({ expanded: false, collapse: null });
  }, [collapse, expanded]);

  const stackStyle = useAnimatedStyle(() => {
    const p = progress.value;
    const collapsed = collapsedStackHeight(items.length);
    const open = expandedTotal(items.length, heights);
    return {
      height: interpolate(p, [0, 1], [collapsed, open], Extrapolation.CLAMP),
    };
  }, [heights, items.length]);

  const first = items[0];
  const showDeck = !hidden && items.length > 0;
  const stackH = collapsedStackHeight(items.length);

  return (
    <View className="flex-1">
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        scrollEnabled={expanded}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: expanded ? "flex-start" : "center",
          paddingTop,
          paddingBottom: bottomInset,
          paddingHorizontal: 20,
        }}
      >
        {header}
        {showDeck ? (
          <Animated.View
            entering={
              boot && motion
                ? bootFadeEnter(BOOT_DECK_DELAY_MS, BOOT_DECK_RISE_PX)
                : undefined
            }
            className={header ? "mt-7 w-full" : "w-full"}
          >
            {items.map((item, index) => (
              <View
                key={`measure-${item.id}`}
                pointerEvents="none"
                collapsable={false}
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                onLayout={(event) => {
                  setMeasuredHeight(
                    index,
                    Math.ceil(event.nativeEvent.layout.height),
                  );
                }}
                className="absolute left-0 right-0 px-[18px] py-4 opacity-0"
              >
                <View className="flex-row items-start gap-3">
                  <Text className="text-[28px] leading-[32px]">{item.emoji}</Text>
                  <View className="min-w-0 flex-1">
                    <Text variant="label" weight="semibold">
                      {item.title}
                    </Text>
                    <Text variant="body" tone="muted" className="mt-0.5">
                      {item.body}
                    </Text>
                  </View>
                </View>
                <View className="mt-4 min-h-11" />
              </View>
            ))}
            <Pressable
              testID="suggestion-expand"
              accessibilityRole="button"
              accessibilityLabel={first?.title}
              accessibilityHint="Show suggestions"
              accessible={!expanded}
              disabled={expanded}
              onPress={expand}
              pointerEvents={expanded ? "box-none" : "auto"}
            >
              <Animated.View
                pointerEvents="box-none"
                style={[
                  {
                    height: stackH,
                  },
                  stackStyle,
                ]}
              >
                {items.map((item, index) => (
                  <SuggestionCard
                    key={item.id}
                    item={item}
                    index={index}
                    count={items.length}
                    progress={progress}
                    expanded={expanded}
                    height={heights[index] ?? 0}
                    heights={heights}
                  />
                ))}
              </Animated.View>
            </Pressable>
          </Animated.View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: CARD_RADIUS,
  },
  cardSurface: {
    borderRadius: CARD_RADIUS,
  },
  cardRim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cta: {
    borderWidth: StyleSheet.hairlineWidth,
  },
});
