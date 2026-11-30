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
import { usePearlForeground } from "@/src/navigation-theme";

const MaskedView = MaskedViewOrigin as unknown as FC<{
  readonly style?: object;
  readonly maskElement: ReactNode;
  readonly children?: ReactNode;
}>;

/** Fits header title slot; equal columns keep the active label centered. */
const SLOT_WIDTH = 232;
const COLUMN = SLOT_WIDTH / 3;

const SLIDE_SPRING = {
  damping: 26,
  stiffness: 340,
  mass: 0.5,
} as const;

const MORPH_MS = 240;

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

/**
 * Header title strip: active label crowned in the center, neighbors peeking
 * through soft edge dissolves. Page changes slide a full column while labels
 * morph weight, then settle so motion reads continuous with the body pager.
 */
export function HomeOverviewTitleCarousel() {
  const { index, setIndex, registerTitleScroller } = useHomeOverview();
  const foreground = usePearlForeground();
  const [reduceMotion, setReduceMotion] = useState(false);
  // Labels lag the store index until the slide finishes (avoids a hard swap).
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

    // Mid-flight retarget: snap to the latest page instead of queuing.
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
  }, [busy, direction, displayIndex, index, progress, reduceMotion, settle, slide]);

  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: slide.value }],
  }));

  const leftStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const dir = direction.value;
    if (dir < 0) {
      // Rightward: left neighbor rises into active.
      return {
        opacity: SIDE_OPACITY + (1 - SIDE_OPACITY) * t,
        transform: [{ scale: SIDE_SCALE + (1 - SIDE_SCALE) * t }],
      };
    }
    if (dir > 0) {
      // Leftward: left neighbor softens further as it exits.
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
    // Active cools into a side as it leaves center.
    return {
      opacity: 1 - (1 - SIDE_OPACITY) * t,
      transform: [{ scale: 1 - (1 - SIDE_SCALE) * t }],
    };
  });

  const rightStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const dir = direction.value;
    if (dir > 0) {
      // Leftward: right neighbor rises into active.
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
      style={styles.viewport}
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
                  <Stop offset="0.14" stopColor="#fff" stopOpacity="0.55" />
                  <Stop offset="0.28" stopColor="#fff" stopOpacity="1" />
                  <Stop offset="0.72" stopColor="#fff" stopOpacity="1" />
                  <Stop offset="0.86" stopColor="#fff" stopOpacity="0.55" />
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

const styles = StyleSheet.create({
  viewport: {
    width: SLOT_WIDTH,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  maskHost: {
    width: SLOT_WIDTH,
    height: 28,
  },
  maskRoot: {
    flex: 1,
    backgroundColor: "transparent",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    width: SLOT_WIDTH,
    height: 28,
  },
  column: {
    width: COLUMN,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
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

