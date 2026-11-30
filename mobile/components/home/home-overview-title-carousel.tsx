import {
  useCallback,
  useEffect,
  useState,
  type FC,
  type ReactNode,
} from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
// React 19 typings for this package are incomplete; cast for JSX.
import MaskedViewOrigin from "@react-native-masked-view/masked-view";

import { useHomeOverview } from "@/components/home/home-overview-context";
import {
  HOME_OVERVIEW_PAGE_COUNT,
  HOME_OVERVIEW_PAGES,
  type HomeOverviewPageDef,
} from "@/components/home/home-overview-pages";
import { WalkthroughHost } from "@/components/home/home-walkthrough";
import {
  KeyboardController,
  useKeyboardHandler,
} from "@/src/keyboard-controller";
import { usePearlForeground } from "@/src/navigation-theme";

const MaskedView = MaskedViewOrigin as unknown as FC<{
  readonly style?: object;
  readonly maskElement: ReactNode;
  readonly children?: ReactNode;
}>;

/**
 * Wide enough that the longest label ("Automations") never ellipsizes in the
 * center column; side peeks dissolve via the mask (clip, not "…").
 */
const SLOT_WIDTH = 268;
const COLUMN = SLOT_WIDTH / 3;
const TITLE_HEIGHT = 32;

const SLIDE_SPRING = {
  damping: 26,
  stiffness: 340,
  mass: 0.5,
} as const;

const MORPH_MS = 240;
const COMPOSE_MS = 280;
const COMPOSE_EASE = Easing.out(Easing.cubic);

const SIDE_OPACITY = 0.28;
/** Same 17pt type; sides shrink so morphing into active never pops font size. */
const SIDE_SCALE = 0.88;

function wrapIndex(value: number): number {
  return (
    ((value % HOME_OVERVIEW_PAGE_COUNT) + HOME_OVERVIEW_PAGE_COUNT) %
    HOME_OVERVIEW_PAGE_COUNT
  );
}

/** Shortest signed step on a 3-page ring (−1, 0, or +1). */
function ringStep(from: number, to: number): number {
  let delta = to - from;
  if (delta > HOME_OVERVIEW_PAGE_COUNT / 2) {
    delta -= HOME_OVERVIEW_PAGE_COUNT;
  } else if (delta < -HOME_OVERVIEW_PAGE_COUNT / 2) {
    delta += HOME_OVERVIEW_PAGE_COUNT;
  }
  return Math.sign(delta);
}

function pagesFor(index: number): {
  prev: HomeOverviewPageDef;
  current: HomeOverviewPageDef;
  next: HomeOverviewPageDef;
} {
  return {
    prev: HOME_OVERVIEW_PAGES[wrapIndex(index - 1)]!,
    current: HOME_OVERVIEW_PAGES[index]!,
    next: HOME_OVERVIEW_PAGES[wrapIndex(index + 1)]!,
  };
}

function OverviewPeekStrip({
  foreground,
  reduceMotion,
}: {
  foreground: string;
  reduceMotion: boolean;
}) {
  const { index, setIndex, registerTitleScroller } = useHomeOverview();
  const [displayIndex, setDisplayIndex] = useState(index);
  const slide = useSharedValue(0);
  const progress = useSharedValue(0);
  const direction = useSharedValue(0);
  const busy = useSharedValue(false);

  const { prev, current, next } = pagesFor(displayIndex);

  useEffect(() => {
    registerTitleScroller(() => {});
    return () => registerTitleScroller(null);
  }, [registerTitleScroller]);

  const settle = useCallback(
    (target: number) => {
      setDisplayIndex(target);
      slide.value = 0;
      progress.value = 0;
      direction.value = 0;
      busy.value = false;
    },
    [busy, direction, progress, slide],
  );

  useEffect(() => {
    if (index === displayIndex) return;

    const step = ringStep(displayIndex, index);
    if (step === 0 || reduceMotion) {
      settle(index);
      return;
    }

    if (busy.value) {
      settle(index);
      return;
    }

    busy.value = true;
    direction.value = step;
    slide.value = 0;
    progress.value = 0;

    slide.value = withSpring(-step * COLUMN, SLIDE_SPRING, (finished) => {
      if (finished) {
        runOnJS(settle)(index);
      }
    });
    progress.value = withTiming(1, {
      duration: MORPH_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [
    busy,
    direction,
    displayIndex,
    index,
    progress,
    reduceMotion,
    settle,
    slide,
  ]);

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: slide.value }],
  }));

  const leftStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const dir = direction.value;
    if (dir < 0) {
      return {
        opacity: SIDE_OPACITY + (1 - SIDE_OPACITY) * t,
        transform: [{ scale: SIDE_SCALE + (1 - SIDE_SCALE) * t }],
      };
    }
    if (dir > 0) {
      return {
        opacity: SIDE_OPACITY * (1 - 0.55 * t),
        transform: [{ scale: SIDE_SCALE }],
      };
    }
    return { opacity: SIDE_OPACITY, transform: [{ scale: SIDE_SCALE }] };
  });

  const centerStyle = useAnimatedStyle(() => {
    const t = progress.value;
    if (direction.value === 0) {
      return { opacity: 1, transform: [{ scale: 1 }] };
    }
    return {
      opacity: 1 - (1 - SIDE_OPACITY) * t,
      transform: [{ scale: 1 - (1 - SIDE_SCALE) * t }],
    };
  });

  const rightStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const dir = direction.value;
    if (dir > 0) {
      return {
        opacity: SIDE_OPACITY + (1 - SIDE_OPACITY) * t,
        transform: [{ scale: SIDE_SCALE + (1 - SIDE_SCALE) * t }],
      };
    }
    if (dir < 0) {
      return {
        opacity: SIDE_OPACITY * (1 - 0.55 * t),
        transform: [{ scale: SIDE_SCALE }],
      };
    }
    return { opacity: SIDE_OPACITY, transform: [{ scale: SIDE_SCALE }] };
  });

  return (
    <View
      style={styles.strip}
      accessibilityRole="adjustable"
      accessibilityLabel={`${current.label}, overview page`}
    >
      <MaskedView
        style={styles.maskHost}
        maskElement={
          <View style={styles.maskRoot}>
            <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient
                  id="homeOverviewTitleFade"
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="0"
                >
                  <Stop offset="0" stopColor="#fff" stopOpacity="0" />
                  <Stop offset="0.18" stopColor="#fff" stopOpacity="0.45" />
                  <Stop offset="0.34" stopColor="#fff" stopOpacity="1" />
                  <Stop offset="0.66" stopColor="#fff" stopOpacity="1" />
                  <Stop offset="0.82" stopColor="#fff" stopOpacity="0.45" />
                  <Stop offset="1" stopColor="#fff" stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Rect
                width="100%"
                height="100%"
                fill="url(#homeOverviewTitleFade)"
              />
            </Svg>
          </View>
        }
      >
        <Animated.View style={[styles.row, rowStyle]}>
          <Animated.View style={[styles.column, leftStyle]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={prev.label}
              hitSlop={10}
              onPress={() => setIndex(displayIndex - 1, "tap")}
              style={styles.hit}
            >
              <Text
                style={[styles.label, { color: foreground }]}
                numberOfLines={1}
                ellipsizeMode="clip"
              >
                {prev.label}
              </Text>
            </Pressable>
          </Animated.View>

          <Animated.View
            style={[styles.column, centerStyle]}
            accessibilityRole="header"
          >
            <Text
              style={[styles.label, styles.labelActive, { color: foreground }]}
              numberOfLines={1}
              ellipsizeMode="clip"
            >
              {current.label}
            </Text>
          </Animated.View>

          <Animated.View style={[styles.column, rightStyle]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={next.label}
              hitSlop={10}
              onPress={() => setIndex(displayIndex + 1, "tap")}
              style={styles.hit}
            >
              <Text
                style={[styles.label, { color: foreground }]}
                numberOfLines={1}
                ellipsizeMode="clip"
              >
                {next.label}
              </Text>
            </Pressable>
          </Animated.View>
        </Animated.View>
      </MaskedView>
    </View>
  );
}

/**
 * Empty-home title: overview peek strip, flipping up to “New Chat” while the
 * composer keyboard is open.
 */
export function HomeOverviewTitleCarousel() {
  const foreground = usePearlForeground();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [composing, setComposing] = useState(() =>
    KeyboardController.isVisible(),
  );
  const composeProgress = useSharedValue(
    KeyboardController.isVisible() ? 1 : 0,
  );

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const syncComposing = useCallback(
    (open: boolean) => {
      setComposing(open);
      if (reduceMotion) {
        composeProgress.value = open ? 1 : 0;
        return;
      }
      composeProgress.value = withTiming(open ? 1 : 0, {
        duration: COMPOSE_MS,
        easing: COMPOSE_EASE,
      });
    },
    [composeProgress, reduceMotion],
  );

  useKeyboardHandler(
    {
      onStart: (event) => {
        "worklet";
        runOnJS(syncComposing)(event.height > 0);
      },
      onEnd: (event) => {
        "worklet";
        runOnJS(syncComposing)(event.height > 0);
      },
    },
    [syncComposing],
  );

  // Stay in the header title row — no vertical travel (native headers don't
  // reliably clip transformed children, which sent "New Chat" into the island).
  const carouselStyle = useAnimatedStyle(() => {
    const t = composeProgress.value;
    return {
      opacity: interpolate(t, [0, 0.5], [1, 0], Extrapolation.CLAMP),
      transform: [
        {
          translateY: interpolate(t, [0, 1], [0, -8], Extrapolation.CLAMP),
        },
        {
          scale: interpolate(t, [0, 1], [1, 0.94], Extrapolation.CLAMP),
        },
      ],
    };
  });

  const newChatStyle = useAnimatedStyle(() => {
    const t = composeProgress.value;
    return {
      opacity: interpolate(t, [0.4, 1], [0, 1], Extrapolation.CLAMP),
      transform: [
        {
          scale: interpolate(t, [0.4, 1], [0.94, 1], Extrapolation.CLAMP),
        },
      ],
    };
  });

  return (
    <WalkthroughHost id="carousel" style={styles.viewport}>
      <View
        collapsable={false}
        style={styles.fill}
        accessibilityRole="header"
        accessibilityLabel={composing ? "New Chat" : undefined}
      >
        <Animated.View
          collapsable={false}
          style={[styles.layer, carouselStyle]}
          pointerEvents={composing ? "none" : "auto"}
        >
          <OverviewPeekStrip
            foreground={foreground}
            reduceMotion={reduceMotion}
          />
        </Animated.View>

        <Animated.View
          collapsable={false}
          style={[styles.layer, styles.newChatLayer, newChatStyle]}
          pointerEvents="none"
        >
          <Text
            style={[styles.label, styles.labelActive, { color: foreground }]}
            numberOfLines={1}
          >
            New Chat
          </Text>
        </Animated.View>
      </View>
    </WalkthroughHost>
  );
}

const styles = StyleSheet.create({
  viewport: {
    width: SLOT_WIDTH,
    height: TITLE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  fill: {
    width: SLOT_WIDTH,
    height: TITLE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  layer: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  newChatLayer: {
    zIndex: 1,
  },
  strip: {
    width: SLOT_WIDTH,
    height: TITLE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  maskHost: {
    width: SLOT_WIDTH,
    height: TITLE_HEIGHT,
  },
  maskRoot: {
    flex: 1,
    backgroundColor: "transparent",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    width: SLOT_WIDTH,
    height: TITLE_HEIGHT,
  },
  column: {
    width: COLUMN,
    height: TITLE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  hit: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: 17,
    fontWeight: "600",
    letterSpacing: -0.25,
    textAlign: "center",
  },
  labelActive: {
    fontWeight: "700",
  },
});
