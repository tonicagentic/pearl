import {
  useCallback,
  useEffect,
  useRef,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { AutomationsHubBody } from "@/components/automations/automations-hub-body";
import { FinancesHubBody } from "@/components/finances/finances-hub-body";
import { GoalsHubBody } from "@/components/goals/goals-hub-body";
import { useHomeOverview } from "@/components/home/home-overview-context";
import {
  HOME_OVERVIEW_LOOP_START,
  bufferToLogicalIndex,
  homeOverviewLoopReset,
  logicalToBufferIndex,
} from "@/components/home/home-overview-loop";
import {
  HOME_OVERVIEW_PAGES,
  type HomeOverviewPage,
} from "@/components/home/home-overview-pages";
import { OverviewBlurEntrance } from "@/components/home/overview-blur-entrance";
import { useHomeWalkthrough } from "@/components/home/home-walkthrough";
import { TodayHubBody } from "@/components/home/today-hub-body";
import { LibraryHubBody } from "@/components/library/library-hub-body";
import { ProjectsHubBody } from "@/components/projects/projects-hub-body";
import { TasksHubBody } from "@/components/tasks/tasks-hub-body";
import { overviewProjectHref } from "@/src/overview-ui";

type HomeOverviewPagerProps = {
  /** Extra top padding when embedded under the nav (welcome empty chat). */
  readonly topPad?: number;
};

function HubPage({
  pageWidth,
  bottomPad,
  topPad = 0,
  children,
}: {
  pageWidth: number;
  bottomPad: number;
  topPad?: number;
  children: ReactNode;
}) {
  return (
    <View style={{ width: pageWidth, height: "100%" }}>
      <ScrollView
        style={styles.pageScroll}
        contentContainerStyle={[
          styles.pageContent,
          { paddingBottom: bottomPad, paddingTop: topPad },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </View>
  );
}

function HubBody({
  pageKey,
  composerBottom,
}: {
  pageKey: HomeOverviewPage;
  composerBottom: number;
}) {
  switch (pageKey) {
    case "today":
      return <TodayHubBody />;
    case "projects":
      return <ProjectsHubBody projectHref={overviewProjectHref} />;
    case "goals":
      return <GoalsHubBody />;
    case "tasks":
      return <TasksHubBody inlineLists />;
    case "automations":
      return <AutomationsHubBody />;
    case "library":
      // LegendList needs its own bottom inset when nested in the pager ScrollView.
      return <LibraryHubBody contentBottom={composerBottom} />;
    case "finances":
      return <FinancesHubBody />;
  }
}

/** Endless horizontal pager for home empty overview hubs. */
export function HomeOverviewPager({ topPad = 0 }: HomeOverviewPagerProps) {
  const { index, setIndex, registerBodyScroller } = useHomeOverview();
  const { hideOverview } = useHomeWalkthrough();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const { width: pageWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottomPad = 140 + insets.bottom;
  const pagerRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const suppressingRef = useRef(false);
  const showHubs = !hideOverview;

  const bufferKeys: HomeOverviewPage[] = [
    HOME_OVERVIEW_PAGES[HOME_OVERVIEW_PAGES.length - 1]!.key,
    ...HOME_OVERVIEW_PAGES.map((page) => page.key),
    HOME_OVERVIEW_PAGES[0]!.key,
  ];

  const scrollToLogical = useCallback(
    (logical: number, animated: boolean) => {
      if (pageWidth <= 0) return;
      const buffer = logicalToBufferIndex(logical);
      suppressingRef.current = true;
      pagerRef.current?.scrollTo({
        x: buffer * pageWidth,
        animated,
      });
      requestAnimationFrame(() => {
        suppressingRef.current = false;
      });
    },
    [pageWidth],
  );

  useEffect(() => {
    registerBodyScroller(scrollToLogical);
    return () => registerBodyScroller(null);
  }, [registerBodyScroller, scrollToLogical]);

  useEffect(() => {
    if (!showHubs) return;
    scrollToLogical(index, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- remount / width only
  }, [pageWidth, showHubs]);

  const settle = useCallback(
    (offsetX: number) => {
      if (suppressingRef.current || pageWidth <= 0) return;
      const buffer = Math.round(offsetX / pageWidth);
      const reset = homeOverviewLoopReset(buffer);
      if (reset != null) {
        suppressingRef.current = true;
        pagerRef.current?.scrollTo({
          x: reset * pageWidth,
          animated: false,
        });
        requestAnimationFrame(() => {
          suppressingRef.current = false;
        });
        setIndex(bufferToLogicalIndex(reset), "body");
        return;
      }
      setIndex(bufferToLogicalIndex(buffer), "body");
    },
    [pageWidth, setIndex],
  );

  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      settle(event.nativeEvent.contentOffset.x);
    },
    [settle],
  );

  return (
    <View
      style={[styles.root, { backgroundColor }]}
      testID="home-overview-pager"
    >
      <OverviewBlurEntrance active={showHubs}>
        <ScrollView
          ref={pagerRef}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          bounces={false}
          keyboardShouldPersistTaps="handled"
          onMomentumScrollEnd={onMomentumScrollEnd}
          contentOffset={{ x: HOME_OVERVIEW_LOOP_START * pageWidth, y: 0 }}
          style={styles.pager}
          contentContainerStyle={styles.pagerContent}
        >
          {bufferKeys.map((pageKey, bufferIndex) => (
            <HubPage
              key={`${pageKey}-${bufferIndex}`}
              pageWidth={pageWidth}
              bottomPad={bottomPad}
              topPad={topPad}
            >
              <HubBody pageKey={pageKey} composerBottom={bottomPad} />
            </HubPage>
          ))}
        </ScrollView>
      </OverviewBlurEntrance>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignSelf: "stretch",
  },
  fill: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
  pagerContent: {
    flexGrow: 1,
  },
  pageScroll: {
    flex: 1,
  },
  pageContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
  },
});
