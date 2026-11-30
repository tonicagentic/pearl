import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useHomeOverview } from "@/components/home/home-overview-context";
import { HOME_OVERVIEW_PAGE_COUNT } from "@/components/home/home-overview-pages";
import { usePearlForeground } from "@/src/navigation-theme";

function wrapIndex(value: number): number {
  return (
    ((value % HOME_OVERVIEW_PAGE_COUNT) + HOME_OVERVIEW_PAGE_COUNT) %
    HOME_OVERVIEW_PAGE_COUNT
  );
}

/**
 * Header title strip: active label centered, prev/next peeking faded so the
 * endless pager is discoverable. Taps jump; body swipe updates via the store.
 */
export function HomeOverviewTitleCarousel() {
  const { index, pages, setIndex, registerTitleScroller } = useHomeOverview();
  const foreground = usePearlForeground();

  const prev = pages[wrapIndex(index - 1)]!;
  const current = pages[index]!;
  const next = pages[wrapIndex(index + 1)]!;

  useEffect(() => {
    // Peek strip re-renders from store index — no scroll position to drive.
    registerTitleScroller(() => {});
    return () => registerTitleScroller(null);
  }, [registerTitleScroller]);

  return (
    <View style={styles.root} accessibilityRole="adjustable">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={prev.label}
        hitSlop={8}
        onPress={() => setIndex(index - 1, "tap")}
        style={styles.side}
      >
        <Text
          style={[styles.sideLabel, { color: foreground }]}
          numberOfLines={1}
        >
          {prev.label}
        </Text>
      </Pressable>

      <Text
        style={[styles.activeLabel, { color: foreground }]}
        numberOfLines={1}
        accessibilityRole="header"
      >
        {current.label}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={next.label}
        hitSlop={8}
        onPress={() => setIndex(index + 1, "tap")}
        style={styles.side}
      >
        <Text
          style={[styles.sideLabel, { color: foreground }]}
          numberOfLines={1}
        >
          {next.label}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    maxWidth: 280,
    paddingHorizontal: 4,
  },
  side: {
    flexShrink: 1,
    minWidth: 0,
    maxWidth: 72,
  },
  sideLabel: {
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: -0.2,
    opacity: 0.32,
    textAlign: "center",
  },
  activeLabel: {
    flexShrink: 0,
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: -0.2,
    textAlign: "center",
    paddingHorizontal: 2,
  },
});
