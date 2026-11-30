import {
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
  isHomeWalkthroughForced,
  loadHomeWalkthroughCompleted,
  peekHomeWalkthroughCompleted,
  saveHomeWalkthroughCompleted,
} from "@/src/home-walkthrough";

export type HomeWalkthroughTarget = "composer" | "carousel";

export type HomeWalkthroughStep = HomeWalkthroughTarget;

export type WalkthroughFrame = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

type MeasureNode = {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

type Listener = () => void;

type WalkthroughState = {
  /** Armed until tour starts. */
  readonly pending: boolean;
  /** Active overlay step; null when idle / after exit. */
  readonly step: HomeWalkthroughStep | null;
  /** Overlay is fading out before Today reveals. */
  readonly exiting: boolean;
  /** Hide hub bodies until reveal after dismiss. */
  readonly hideOverview: boolean;
  readonly frames: Readonly<
    Record<HomeWalkthroughTarget, WalkthroughFrame | null>
  >;
};

const HOLE_PAD = 10;
const HOLE_RADIUS = 16;
const DIM = "rgba(0,0,0,0.58)";
const ENTER_MS = 320;
const MORPH_MS = 380;
const EXIT_MS = 260;
const REVEAL_MS = 360;

const STEP_COPY: Record<
  HomeWalkthroughStep,
  { readonly title: string; readonly body: string }
> = {
  composer: {
    title: "Ask Pearl",
    body: "Ask Pearl questions, and it can search the web, your workspace, and connected apps, and work with you to reason through things on your mind.",
  },
  carousel: {
    title: "Workspace views",
    body: "Swipe between workspace views to manage projects, goals, tasks, and more.",
  },
};

let state: WalkthroughState = {
  pending: false,
  step: null,
  exiting: false,
  hideOverview: false,
  frames: { composer: null, carousel: null },
};
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): WalkthroughState {
  return state;
}

/** Test / debug snapshot of the module store. */
export function getHomeWalkthroughStateForTests(): WalkthroughState {
  return state;
}

function setState(next: WalkthroughState): void {
  state = next;
  emit();
}

/** Test helper — clears runtime tour state (not SecureStore). */
export function resetHomeWalkthroughRuntimeForTests(): void {
  state = {
    pending: false,
    step: null,
    exiting: false,
    hideOverview: false,
    frames: { composer: null, carousel: null },
  };
  emit();
}

/** Call when interactive sign-in sets `authHandOff` (or FORCE on empty home). */
export async function armHomeWalkthrough(): Promise<void> {
  if (!isHomeWalkthroughForced()) {
    const completed =
      peekHomeWalkthroughCompleted() ?? (await loadHomeWalkthroughCompleted());
    if (completed) return;
  }
  if (state.pending || state.step != null || state.exiting) return;
  setState({ ...state, pending: true });
}

export function startHomeWalkthrough(): void {
  if (!state.pending && state.step == null) return;
  if (!isHomeWalkthroughForced() && peekHomeWalkthroughCompleted() === true) {
    setState({
      pending: false,
      step: null,
      exiting: false,
      hideOverview: false,
      frames: state.frames,
    });
    return;
  }
  setState({
    ...state,
    pending: false,
    step: "composer",
    exiting: false,
    hideOverview: true,
  });
}

export function advanceHomeWalkthrough(): void {
  if (state.exiting) return;
  if (state.step === "composer") {
    setState({ ...state, step: "carousel" });
    return;
  }
  requestFinishHomeWalkthrough();
}

/** Begin exit animation; overlay calls `completeHomeWalkthroughExit` when done. */
export function requestFinishHomeWalkthrough(): void {
  if (state.step == null || state.exiting) return;
  setState({ ...state, exiting: true });
}

export async function completeHomeWalkthroughExit(): Promise<void> {
  await saveHomeWalkthroughCompleted();
  setState({
    pending: false,
    step: null,
    exiting: false,
    hideOverview: false,
    frames: state.frames,
  });
}

/** @deprecated Prefer requestFinish → completeExit for animated dismiss. */
export async function finishHomeWalkthrough(): Promise<void> {
  requestFinishHomeWalkthrough();
  // Tests / sync path: complete immediately if overlay isn’t mounted.
  if (state.exiting) {
    await completeHomeWalkthroughExit();
  }
}

export function setWalkthroughFrame(
  target: HomeWalkthroughTarget,
  frame: WalkthroughFrame | null,
): void {
  if (
    state.frames[target]?.x === frame?.x &&
    state.frames[target]?.y === frame?.y &&
    state.frames[target]?.width === frame?.width &&
    state.frames[target]?.height === frame?.height
  ) {
    return;
  }
  setState({
    ...state,
    frames: { ...state.frames, [target]: frame },
  });
}

export function useHomeWalkthrough(): WalkthroughState & {
  readonly active: boolean;
  readonly overlayVisible: boolean;
  readonly advance: () => void;
  readonly skip: () => void;
} {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    ...snapshot,
    active: snapshot.step != null && !snapshot.exiting,
    overlayVisible: snapshot.step != null,
    advance: advanceHomeWalkthrough,
    skip: requestFinishHomeWalkthrough,
  };
}

/** Measure host — wrap spotlight targets; reports window frames. */
export function WalkthroughHost({
  id,
  children,
  style,
  className,
}: {
  readonly id: HomeWalkthroughTarget;
  readonly children?: ReactNode;
  readonly style?: object;
  readonly className?: string;
}) {
  const ref = useRef<MeasureNode | null>(null);

  const report = useCallback(() => {
    const node = ref.current;
    if (!node || typeof node.measureInWindow !== "function") return;
    node.measureInWindow((x, y, width, height) => {
      if (width <= 0 || height <= 0) {
        setWalkthroughFrame(id, null);
        return;
      }
      setWalkthroughFrame(id, { x, y, width, height });
    });
  }, [id]);

  const onLayout = useCallback(
    (_event: LayoutChangeEvent) => {
      report();
    },
    [report],
  );

  useEffect(() => {
    report();
    return () => setWalkthroughFrame(id, null);
  }, [id, report]);

  return (
    <View
      ref={ref as never}
      collapsable={false}
      onLayout={onLayout}
      style={style}
      className={className}
    >
      {children}
    </View>
  );
}

/** Match home-overview-title-carousel strip metrics. */
const TITLE_SLOT_WIDTH = 268;
const TITLE_SLOT_HEIGHT = 32;

function holeFromFrame(frame: WalkthroughFrame | null): WalkthroughFrame | null {
  if (!frame) return null;
  return {
    x: Math.max(0, frame.x - HOLE_PAD),
    y: Math.max(0, frame.y - HOLE_PAD),
    width: frame.width + HOLE_PAD * 2,
    height: frame.height + HOLE_PAD * 2,
  };
}

/**
 * Header-portal measures are unreliable under a Modal — always synthesize a
 * tight hole over the title strip (Finances | Today | Projects).
 */
function resolveCarouselHole(
  windowWidth: number,
  headerHeight: number,
  insetTop: number,
): WalkthroughFrame {
  const height = TITLE_SLOT_HEIGHT + HOLE_PAD * 2;
  const width = TITLE_SLOT_WIDTH + HOLE_PAD * 2;
  // Center the title strip in the nav bar below the status area.
  const barTop = insetTop;
  const barHeight = Math.max(headerHeight - insetTop, TITLE_SLOT_HEIGHT + 8);
  const y = barTop + Math.max(0, (barHeight - height) / 2);
  return {
    x: Math.max(0, (windowWidth - width) / 2),
    y: Math.max(insetTop, y),
    width,
    height,
  };
}

const CALLOUT_GAP = 20;
const CALLOUT_FALLBACK_HEIGHT = 180;

function calloutTopForHole(
  step: HomeWalkthroughStep,
  hole: WalkthroughFrame,
  windowHeight: number,
  cardHeight: number,
  minTop: number,
  /** Full nav chrome height — carousel card must clear this. */
  headerHeight: number,
): number {
  const height = cardHeight > 0 ? cardHeight : CALLOUT_FALLBACK_HEIGHT;
  if (step === "composer") {
    // Sit just above the composer hole.
    return Math.max(minTop, hole.y - height - CALLOUT_GAP);
  }
  // Below the spotlight and fully under the native header (title + toolbar).
  const belowHole = hole.y + hole.height + CALLOUT_GAP;
  // Extra pad — liquid-glass header often needs more than useHeaderHeight alone.
  const belowHeader = Math.max(headerHeight, minTop + 44) + 28;
  return Math.min(
    Math.max(belowHole, belowHeader),
    windowHeight - height - CALLOUT_GAP,
  );
}

/**
 * Full-screen dim with a morphing rounded hole + callout.
 * Mount while `overlayVisible` so exit can finish animating.
 */
export function HomeWalkthroughOverlay() {
  const { step, frames, exiting, overlayVisible, advance, skip } =
    useHomeWalkthrough();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const card = useCSSVariable("--color-card") as string | undefined;
  const foreground = useCSSVariable("--color-foreground") as string | undefined;

  const dimProgress = useSharedValue(0);
  const cardProgress = useSharedValue(0);
  const copyProgress = useSharedValue(1);
  const holeX = useSharedValue(0);
  const holeY = useSharedValue(0);
  const holeW = useSharedValue(1);
  const holeH = useSharedValue(1);
  const calloutTop = useSharedValue(120);
  const holeAppliedRef = useRef(false);
  const cardHeightRef = useRef(CALLOUT_FALLBACK_HEIGHT);

  const displayStep = step ?? "composer";
  const copy = STEP_COPY[displayStep];
  const isLast = displayStep === "carousel";
  const enteredRef = useRef(false);
  // Keep callout below the status bar / island.
  const minTop = insets.top + 8;

  const resolvedHeaderHeight =
    headerHeight > 0 ? headerHeight : insets.top + 52;

  const resolveHole = useCallback(
    (forStep: HomeWalkthroughStep): WalkthroughFrame | null => {
      if (forStep === "carousel") {
        return resolveCarouselHole(
          windowWidth,
          resolvedHeaderHeight,
          insets.top,
        );
      }
      return holeFromFrame(frames.composer);
    },
    [frames.composer, insets.top, resolvedHeaderHeight, windowWidth],
  );

  const applyHole = useCallback(
    (
      forStep: HomeWalkthroughStep,
      next: WalkthroughFrame | null,
      morph: boolean,
    ) => {
      if (!next) return;
      const timing = {
        duration: morph ? MORPH_MS : ENTER_MS,
        easing: Easing.out(Easing.cubic),
      };
      const nextTop = calloutTopForHole(
        forStep,
        next,
        windowHeight,
        cardHeightRef.current,
        minTop,
        resolvedHeaderHeight,
      );
      if (morph) {
        holeX.value = withTiming(next.x, timing);
        holeY.value = withTiming(next.y, timing);
        holeW.value = withTiming(next.width, timing);
        holeH.value = withTiming(next.height, timing);
        calloutTop.value = withTiming(nextTop, timing);
      } else {
        holeX.value = next.x;
        holeY.value = next.y;
        holeW.value = next.width;
        holeH.value = next.height;
        calloutTop.value = nextTop;
      }
    },
    [
      calloutTop,
      holeH,
      holeW,
      holeX,
      holeY,
      minTop,
      resolvedHeaderHeight,
      windowHeight,
    ],
  );

  // Enter / exit dim + card.
  useEffect(() => {
    if (!overlayVisible) {
      enteredRef.current = false;
      holeAppliedRef.current = false;
      return;
    }
    if (exiting) {
      dimProgress.value = withTiming(0, { duration: EXIT_MS }, (finished) => {
        if (finished) runOnJS(completeHomeWalkthroughExit)();
      });
      cardProgress.value = withTiming(0, { duration: EXIT_MS });
      return;
    }
    if (!enteredRef.current) {
      enteredRef.current = true;
      dimProgress.value = 0;
      cardProgress.value = 0;
      dimProgress.value = withTiming(1, {
        duration: ENTER_MS,
        easing: Easing.out(Easing.cubic),
      });
      cardProgress.value = withTiming(1, {
        duration: ENTER_MS,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [cardProgress, dimProgress, exiting, overlayVisible]);

  // Morph hole + callout when step / frame changes.
  useEffect(() => {
    if (!overlayVisible || !step || exiting) return;
    const hole = resolveHole(step);
    if (!hole) return;
    const morph = holeAppliedRef.current;
    applyHole(step, hole, morph);
    holeAppliedRef.current = true;
  }, [applyHole, exiting, overlayVisible, resolveHole, step]);

  // Crossfade copy on step change.
  useEffect(() => {
    if (!overlayVisible || exiting) return;
    copyProgress.value = 0;
    copyProgress.value = withTiming(1, {
      duration: MORPH_MS * 0.7,
      easing: Easing.out(Easing.cubic),
    });
  }, [copyProgress, displayStep, exiting, overlayVisible]);

  const onCardLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (!(nextHeight > 0)) return;
      const changed = Math.abs(nextHeight - cardHeightRef.current) > 1;
      cardHeightRef.current = nextHeight;
      if (!changed || !step || exiting) return;
      const hole = resolveHole(step);
      if (!hole) return;
      applyHole(step, hole, true);
    },
    [applyHole, exiting, resolveHole, step],
  );

  const dimStyle = useAnimatedStyle(() => ({
    opacity: dimProgress.value,
  }));

  // Four panels around the hole — more reliable than SVG masks in a Modal.
  const dimTopStyle = useAnimatedStyle(() => ({
    position: "absolute" as const,
    left: 0,
    right: 0,
    top: 0,
    height: Math.max(0, holeY.value),
    backgroundColor: DIM,
  }));
  const dimLeftStyle = useAnimatedStyle(() => ({
    position: "absolute" as const,
    left: 0,
    top: holeY.value,
    width: Math.max(0, holeX.value),
    height: Math.max(0, holeH.value),
    backgroundColor: DIM,
  }));
  const dimRightStyle = useAnimatedStyle(() => ({
    position: "absolute" as const,
    left: holeX.value + holeW.value,
    right: 0,
    top: holeY.value,
    height: Math.max(0, holeH.value),
    backgroundColor: DIM,
  }));
  const dimBottomStyle = useAnimatedStyle(() => ({
    position: "absolute" as const,
    left: 0,
    right: 0,
    top: holeY.value + holeH.value,
    bottom: 0,
    backgroundColor: DIM,
  }));
  // Soft ring so the cutout reads as intentional (square panels otherwise).
  const holeRingStyle = useAnimatedStyle(() => ({
    position: "absolute" as const,
    left: holeX.value,
    top: holeY.value,
    width: Math.max(holeW.value, 1),
    height: Math.max(holeH.value, 1),
    borderRadius: HOLE_RADIUS,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: "rgba(255,255,255,0.35)",
  }));

  const cardStyle = useAnimatedStyle(() => {
    const t = cardProgress.value;
    return {
      opacity: t * copyProgress.value,
      transform: [
        {
          translateY: interpolate(t, [0, 1], [14, 0]),
        },
        { scale: interpolate(t, [0, 1], [0.96, 1]) },
      ],
      top: calloutTop.value,
      left: 16,
      right: 16,
      position: "absolute" as const,
      maxWidth: Math.min(360, windowWidth - 32),
      alignSelf: "center" as const,
    };
  });

  if (!overlayVisible) return null;

  // Modal sits above the native Stack toolbar (menu / +), which React zIndex
  // inside the screen body cannot cover.
  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      presentationStyle="overFullScreen"
      onRequestClose={skip}
    >
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <Animated.View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="box-none"
          style={[StyleSheet.absoluteFill, dimStyle]}
        >
          <Animated.View style={dimTopStyle} />
          <Animated.View style={dimLeftStyle} />
          <Animated.View style={dimRightStyle} />
          <Animated.View style={dimBottomStyle} />
          <Animated.View pointerEvents="none" style={holeRingStyle} />
          <Pressable
            accessibilityLabel="Walkthrough backdrop"
            onPress={() => {}}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          pointerEvents="box-none"
          onLayout={onCardLayout}
          style={[
            cardStyle,
            {
              backgroundColor: card ?? "#fff",
              borderRadius: 16,
              padding: 16,
              gap: 12,
              shadowColor: "#000",
              shadowOpacity: 0.18,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 4 },
              elevation: 6,
            },
          ]}
        >
          <Text variant="title" weight="semibold" style={{ color: foreground }}>
            {copy.title}
          </Text>
          <Text variant="body" tone="muted">
            {copy.body}
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginTop: 4,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Skip walkthrough"
              onPress={skip}
              hitSlop={8}
              disabled={exiting}
            >
              <Text variant="secondary" tone="muted">
                Skip
              </Text>
            </Pressable>
            <Button
              label={isLast ? "Done" : "Next"}
              size="inline"
              onPress={advance}
              disabled={exiting}
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** Prefetch completion flag early so arm/start don’t await on the critical path. */
export function usePrefetchHomeWalkthroughCompleted(): void {
  useEffect(() => {
    void loadHomeWalkthroughCompleted();
  }, []);
}

export { REVEAL_MS };
