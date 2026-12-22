import {
  ComposerAddAttachment,
  ComposerAttachments,
  type ComposerAttachmentOwnerRef,
} from "@/components/assistant-ui/elements/attachment.aui";
import { useComposerChrome } from "@/components/assistant-ui/elements/composer-chrome";
import {
  ComposerInputHeightContext,
  ComposerMentionContext,
  DefaultComposerInput,
  type ComposerMentionApi,
  type MentionMenuState,
} from "@/components/assistant-ui/elements/composer-input";
import { ComposerTrailingControls } from "@/components/assistant-ui/elements/composer-trailing-controls";
import {
  COMPOSER_CHIP,
  COMPOSER_COLLAPSED_ROW_HEIGHT,
  COMPOSER_COLLAPSED_SHELL_PAD_Y,
  COMPOSER_EDGE,
  COMPOSER_EXPANDED_INPUT_MIN,
  COMPOSER_HOLD_SPRING,
  COMPOSER_MIN_INPUT,
  COMPOSER_MINIMIZED_BOTTOM_GAP,
  COMPOSER_MINIMIZED_EDGE,
  COMPOSER_MORPH_RANGE,
  COMPOSER_ROW_GAP,
  COMPOSER_SHADOW_DARK,
  COMPOSER_SHADOW_LIGHT,
  COMPOSER_SHELL_PAD_X,
  COMPOSER_SHELL_RADIUS,
  COMPOSER_SHELL_STYLE,
  GLASS_SURFACE_STYLE,
  composerChromeProgress,
  composerHoldScale,
  composerInputWidth,
  composerKeyboardProgress,
  composerPressBump,
  composerWidthProgress,
} from "@/components/assistant-ui/elements/composer-morph";
import { ProjectMentionMenu } from "@/components/assistant-ui/elements/composer-project-mention";
import {
  KeyboardHeightContext,
  KeyboardSpanContext,
} from "@/components/assistant-ui/elements/ios-keyboard-layout.aui";
import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { ThreadComponentsContext } from "@/components/assistant-ui/elements/thread-components-context";
import {
  WaitingActionCard,
  type WaitingAction,
} from "@/components/assistant-ui/elements/waiting-action-card";
import { ComposerModelPicker } from "@/components/chat/model-picker";
import { ComposerRemoteAgentPicker } from "@/components/chat/remote-agent-picker";
import { homeChatComposerClosedBottom } from "@/components/home/home-tab-bar-layout";
import { setComposerExpanded } from "@/src/composer-expanded";
import { focusComposerInput } from "@/src/composer-input-focus";
import { KeyboardController } from "@/src/keyboard-controller";
import { chatAttachmentKey } from "@/src/pending-attachments";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import {
  ComposerPrimitive,
} from "@assistant-ui/react-native";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
} from "react";
import {
  AccessibilityInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

const CAN_USE_LIQUID_GLASS =
  Platform.OS === "ios" &&
  isGlassEffectAPIAvailable() &&
  isLiquidGlassAvailable();

const lightComposerImpact = () => {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};

export type ComposerDockProps = {
  floats: boolean;
  waitingAction: WaitingAction | null | undefined;
  /**
   * Free-text ask_question park — keep the normal composer, but prefer Send
   * over Stop once the draft has a reply.
   */
  textReplyPending?: boolean;
  autoFocus?: boolean;
  focusNewChatKey: number;
  conversationId?: string | null;
  /** Added to the closed dock so it clears the empty-home tab bar. */
  bottomExtra?: number;
  /** Default composer placeholder when no project is attached. */
  composerPlaceholder?: string;
};

/** Floating composer inset; lives under `IosKeyboardLayout` so it can track the keyboard. */
export const ComposerDock: FC<ComposerDockProps> = ({
  floats,
  waitingAction,
  textReplyPending = false,
  autoFocus,
  focusNewChatKey,
  conversationId,
  bottomExtra = 0,
  composerPlaceholder,
}) => {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useContext(KeyboardHeightContext);
  const keyboardSpan = useContext(KeyboardSpanContext);
  const chromeApi = useComposerChrome();
  const safeBottom = insets.bottom;
  const nativeBottom = Math.max(safeBottom, 8);
  const minimizedBottom = Math.max(COMPOSER_MINIMIZED_BOTTOM_GAP, safeBottom - 8);
  const hitlActive = waitingAction != null;
  const scheme = useColorScheme();
  const glassShadow =
    scheme === "dark" ? COMPOSER_SHADOW_DARK : COMPOSER_SHADOW_LIGHT;
  const glassTint =
    scheme === "dark" ? undefined : "rgba(255, 255, 255, 0.72)";
  const shellRimColor =
    scheme === "dark" ? "rgba(255, 255, 255, 0.12)" : "rgba(0, 0, 0, 0.06)";
  const [reducedTransparency, setReducedTransparency] = useState(false);

  useEffect(() => {
    if (!CAN_USE_LIQUID_GLASS) return;
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReducedTransparency,
    );
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReducedTransparency(enabled);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const showGlass = CAN_USE_LIQUID_GLASS && !reducedTransparency;

  const closedComposerBottom = useMemo(
    () =>
      bottomExtra > 0
        ? homeChatComposerClosedBottom(safeBottom)
        : minimizedBottom,
    [bottomExtra, safeBottom, minimizedBottom],
  );
  const dockPaddingBottomNonFloat = useMemo(
    () =>
      bottomExtra > 0
        ? homeChatComposerClosedBottom(safeBottom)
        : safeBottom + 8,
    [bottomExtra, safeBottom],
  );

  // Side inset follows chrome (sticky keeps full width while menus are open);
  // bottom pad still tracks the real keyboard so the dock sits correctly.
  const dockStyle = useAnimatedStyle(() => {
    if (!floats) {
      return {
        paddingBottom: dockPaddingBottomNonFloat,
      };
    }
    // HITL keeps the expanded floating inset (no mini-player tuck).
    if (hitlActive) {
      return {
        paddingHorizontal: COMPOSER_EDGE,
        paddingBottom: closedComposerBottom,
      };
    }
    const lifted = keyboardHeight?.value ?? 0;
    const span = keyboardSpan?.value ?? COMPOSER_MORPH_RANGE;
    const width = composerWidthProgress(
      chromeApi?.widthProgress.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      chromeApi?.textExpanded.value ?? 0,
    );
    const keyboardProgress = composerKeyboardProgress(lifted, span);
    // Monotonic: tuck near the home indicator when closed, then a fixed
    // float above the keyboard spacer — no dip/rise mid-drag.
    return {
      paddingHorizontal: interpolate(
        width,
        [0, 1],
        [COMPOSER_MINIMIZED_EDGE, COMPOSER_EDGE],
        Extrapolation.CLAMP,
      ),
      paddingBottom: interpolate(
        keyboardProgress,
        [0, 1],
        [closedComposerBottom, COMPOSER_EDGE],
        Extrapolation.CLAMP,
      ),
    };
  }, [
    closedComposerBottom,
    dockPaddingBottomNonFloat,
    floats,
    hitlActive,
    chromeApi,
    keyboardHeight,
    keyboardSpan,
  ]);

  return (
    <Animated.View
      pointerEvents={floats ? "box-none" : undefined}
      className={
        floats ? "aui-thread-viewport-footer" : "aui-thread-viewport-footer px-4"
      }
      style={[dockStyle, { overflow: "visible" }]}
    >
      {waitingAction ? (
        <View
          style={[
            {
              marginBottom: 8,
              overflow: "visible",
              borderRadius: COMPOSER_SHELL_RADIUS,
              borderCurve: "continuous",
            },
            glassShadow,
          ]}
        >
          <View
            className="relative p-3"
            style={COMPOSER_SHELL_STYLE}
          >
            {showGlass ? (
              <GlassView
                pointerEvents="none"
                glassEffectStyle="regular"
                tintColor={glassTint}
                isInteractive
                style={GLASS_SURFACE_STYLE}
              />
            ) : (
              <View
                pointerEvents="none"
                className="border-border/60 dark:border-muted-foreground/15 bg-card absolute inset-0 border"
                style={COMPOSER_SHELL_STYLE}
              />
            )}
            <View
              pointerEvents="none"
              style={{
                ...GLASS_SURFACE_STYLE,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: shellRimColor,
              }}
            />
            <WaitingActionCard action={waitingAction} variant="composer" />
          </View>
        </View>
      ) : null}
      <Composer
        autoFocus={autoFocus}
        focusNewChatKey={focusNewChatKey}
        conversationId={conversationId}
        textReplyPending={textReplyPending}
        hitlPending={hitlActive}
        composerPlaceholder={composerPlaceholder}
      />
    </Animated.View>
  );
};

const Composer: FC<{
  autoFocus?: boolean;
  focusNewChatKey: number;
  conversationId?: string | null;
  textReplyPending?: boolean;
  hitlPending?: boolean;
  composerPlaceholder?: string;
}> = ({
  autoFocus,
  focusNewChatKey,
  conversationId = null,
  textReplyPending = false,
  hitlPending = false,
  composerPlaceholder,
}) => {
  const { ComposerInput = DefaultComposerInput } = useContext(
    ThreadComponentsContext,
  );
  const keyboardHeight = useContext(KeyboardHeightContext);
  const keyboardSpan = useContext(KeyboardSpanContext);
  const chromeApi = useComposerChrome();
  // Composer runtime state outlives a thread switch (the external-store runtime
  // is reused). The attachment control keys its clear/restore cycle off this.
  const attachmentSessionKey = `${chatAttachmentKey(conversationId)}:${focusNewChatKey}`;
  const [attachmentOwner] = useState<ComposerAttachmentOwnerRef>(() => ({
    current: null,
    seen: false,
  }));
  // Prefer glass immediately; only swap to the solid card if Reduce
  // Transparency is actually on.
  const [reducedTransparency, setReducedTransparency] = useState(false);
  const [preparingAttachment, setPreparingAttachment] = useState(false);
  const [composerOpen, setComposerOpen] = useState(() =>
    KeyboardController.isVisible(),
  );
  const applyComposerOpen = useCallback((open: boolean) => {
    setComposerOpen(open);
    setComposerExpanded(open);
  }, []);
  useEffect(() => () => setComposerExpanded(false), []);
  useAnimatedReaction(
    () =>
      Platform.OS === "ios"
        ? composerChromeProgress(
            keyboardHeight?.value ?? 0,
            chromeApi?.stickyExpanded.value ?? 0,
            keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
            chromeApi?.textExpanded.value ?? 0,
          ) > 0.45
        : true,
    (open, previous) => {
      if (open === previous) return;
      runOnJS(applyComposerOpen)(open);
    },
  );
  const [mentionMenu, setMentionMenu] = useState<MentionMenuState>({
    open: false,
    query: "",
  });
  const selectHandlerRef = useRef<((project: ProjectDto) => void) | null>(
    null,
  );
  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    enabled: mentionMenu.open,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const mentionApi = useMemo<ComposerMentionApi>(
    () => ({
      setMenu: setMentionMenu,
      selectProject: (project) => {
        selectHandlerRef.current?.(project);
        setMentionMenu({ open: false, query: "" });
      },
      registerSelectHandler: (handler) => {
        selectHandlerRef.current = handler;
      },
    }),
    [],
  );
  const motion = useMotion();
  const { width: windowWidth } = useWindowDimensions();
  const pressed = useSharedValue(0);
  const mentionMenuNode = (
    <ProjectMentionMenu
      open={mentionMenu.open}
      query={mentionMenu.query}
      projects={projectsQuery.data ?? []}
      loading={projectsQuery.isPending && !projectsQuery.data}
      onSelect={mentionApi.selectProject}
    />
  );
  // Cancels rubber-band scroll so the shell stays glued to the keyboard while
  // a downward drag dismisses it (UI-thread only — no async onLayout lag).
  const dismissScrollY = useSharedValue(0);
  const expandedHeight = useSharedValue(COMPOSER_EXPANDED_INPUT_MIN);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdActive = useRef(false);
  const dismissComposerKeyboard = useCallback(() => {
    chromeApi?.collapseNow();
    void KeyboardController.dismiss();
  }, [chromeApi]);
  const onDismissScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      dismissScrollY.value = event.contentOffset.y;
    },
  });
  const onDismissScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!KeyboardController.isVisible()) return;
      const { contentOffset, velocity } = event.nativeEvent;
      // Quick flick or deep rubber-band on the composer finishes the dismiss
      // so the keyboard does not snap back when interactive drag falls short.
      if (contentOffset.y < -28 || (velocity?.y ?? 0) < -0.6) {
        dismissComposerKeyboard();
      }
    },
    [dismissComposerKeyboard],
  );
  const dismissPinStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dismissScrollY.value }],
  }));
  useEffect(() => {
    if (!CAN_USE_LIQUID_GLASS) return;
    let mounted = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReducedTransparency,
    );
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReducedTransparency(enabled);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    [],
  );
  const showGlass = CAN_USE_LIQUID_GLASS && !reducedTransparency;
  const scheme = useColorScheme();
  const glassShadow =
    scheme === "dark" ? COMPOSER_SHADOW_DARK : COMPOSER_SHADOW_LIGHT;
  const glassTint =
    scheme === "dark" ? undefined : "rgba(255, 255, 255, 0.72)";
  const shellRimColor =
    scheme === "dark" ? "rgba(255, 255, 255, 0.12)" : "rgba(0, 0, 0, 0.06)";
  const holdEnabled = Platform.OS === "ios" && motion;

  // Outer chrome pulses slightly while expanded; never transform the TextInput.
  const outerPressStyle = useAnimatedStyle(() => {
    const progress = composerChromeProgress(
      keyboardHeight?.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
      chromeApi?.textExpanded.value ?? 0,
    );
    const bump = composerPressBump(progress, pressed.value, holdEnabled);
    return {
      overflow: "visible" as const,
      transform: [{ scale: bump }],
    };
  });

  const shellStyle = useAnimatedStyle(() => {
    const progress =
      Platform.OS === "ios" && keyboardHeight
        ? composerChromeProgress(
            keyboardHeight.value,
            chromeApi?.stickyExpanded.value ?? 0,
            keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
            chromeApi?.textExpanded.value ?? 0,
          )
        : 1;
    // Collapsed hold shrink only — scaling the focused field dismisses the keyboard.
    const holdScale = composerHoldScale(progress, pressed.value, holdEnabled);
    const collapsedPad = COMPOSER_COLLAPSED_SHELL_PAD_Y;
    return {
      paddingTop: interpolate(progress, [0, 1], [collapsedPad, 10]),
      paddingBottom: interpolate(progress, [0, 1], [collapsedPad, 8]),
      paddingHorizontal: COMPOSER_SHELL_PAD_X,
      transform: [{ scale: holdScale }],
    };
  });

  const inputSpacerStyle = useAnimatedStyle(() => {
    const progress = composerChromeProgress(
      keyboardHeight?.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
      chromeApi?.textExpanded.value ?? 0,
    );
    return {
      height: interpolate(progress, [0, 1], [0, expandedHeight.value]),
    };
  });

  const actionRowStyle = useAnimatedStyle(() => {
    const progress = composerChromeProgress(
      keyboardHeight?.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
      chromeApi?.textExpanded.value ?? 0,
    );
    return {
      // Was 16 — left a tall empty gutter under a one-line Ask anything.
      marginTop: interpolate(progress, [0, 1], [0, 6]),
      height: interpolate(
        progress,
        [0, 1],
        [COMPOSER_COLLAPSED_ROW_HEIGHT, COMPOSER_MIN_INPUT],
      ),
      alignItems: "center" as const,
      // Above the absolute text field so + / send stay tappable when the
      // field's frame still covers this row (width opens before height).
      zIndex: 3,
    };
  });

  // Model switcher appears only in the composer open state; collapsed capsule
  // stays compact and lets taps go straight to the text field.
  const modelPickerStyle = useAnimatedStyle(() => {
    const progress = composerChromeProgress(
      keyboardHeight?.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
      chromeApi?.textExpanded.value ?? 0,
    );
    return {
      opacity: interpolate(progress, [0.5, 1], [0, 1], Extrapolation.CLAMP),
      maxWidth: interpolate(progress, [0.45, 1], [0, 184], Extrapolation.CLAMP),
      height: COMPOSER_CHIP,
      justifyContent: "center" as const,
      overflow: "hidden" as const,
    };
  });

  const actionClusterStyle = useMemo(
    () => ({
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: COMPOSER_ROW_GAP,
      height: COMPOSER_CHIP,
    }),
    [],
  );

  const inputFrameStyle = useAnimatedStyle(() => {
    const progress = composerChromeProgress(
      keyboardHeight?.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
      chromeApi?.textExpanded.value ?? 0,
    );
    // Positioned inside the in-flow stack (not the shell), so top:0 lines up
    // with the spacer/action row — avoids padding-box drift that left the
    // collapsed field sitting high in the pill.
    const width = composerWidthProgress(
      chromeApi?.widthProgress.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      chromeApi?.textExpanded.value ?? 0,
    );
    const frame = composerInputWidth(windowWidth, width);
    return {
      position: "absolute" as const,
      left: 0,
      width: frame.width,
      top: 0,
      height: interpolate(
        progress,
        [0, 1],
        [COMPOSER_COLLAPSED_ROW_HEIGHT, expandedHeight.value],
      ),
      transform: [{ translateX: frame.left }],
      zIndex: 2,
    };
  });

  // Parent onTouch* observes child touches without the touch-delay RNGH would
  // put on the text field and SwiftUI menus.
  const clearHold = useCallback(() => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    if (!holdActive.current) return;
    holdActive.current = false;
    pressed.value = withSpring(0, COMPOSER_HOLD_SPRING);
  }, [pressed]);

  const beginHold = useCallback(() => {
    if (!holdEnabled) return;
    if (holdTimer.current) clearTimeout(holdTimer.current);
    // Keyboard up: light outer scale + refocus so shell taps do not collapse.
    if (
      KeyboardController.isVisible() ||
      (chromeApi?.stickyExpanded.value ?? 0) > 0.5
    ) {
      holdActive.current = true;
      pressed.value = withSpring(1, COMPOSER_HOLD_SPRING);
      focusComposerInput();
      return;
    }
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      holdActive.current = true;
      pressed.value = withSpring(1, COMPOSER_HOLD_SPRING);
      lightComposerImpact();
    }, 120);
  }, [chromeApi, holdEnabled, pressed]);

  const solidSurface = (
    <View
      pointerEvents="none"
      className="border-border/60 dark:border-muted-foreground/15 bg-card absolute inset-0 border"
      style={COMPOSER_SHELL_STYLE}
    />
  );

  const trailing = (
    <ComposerTrailingControls
      preparingAttachment={preparingAttachment}
      textReplyPending={textReplyPending}
      hitlPending={hitlPending}
      onSend={dismissComposerKeyboard}
    />
  );

  if (Platform.OS !== "ios") {
    return (
      <ComposerMentionContext.Provider value={mentionApi}>
        <ComposerPrimitive.Root className="aui-composer-root relative w-full">
          {mentionMenuNode}
          <View
            style={[
              {
                overflow: "visible",
                borderRadius: COMPOSER_SHELL_RADIUS,
                borderCurve: "continuous",
              },
              glassShadow,
            ]}
          >
            <Animated.View
              className="aui-composer-shell relative gap-2 p-2.5"
              style={COMPOSER_SHELL_STYLE}
            >
              {showGlass ? (
                <GlassView
                  pointerEvents="none"
                  glassEffectStyle="regular"
                  tintColor={glassTint}
                  isInteractive
                  style={GLASS_SURFACE_STYLE}
                />
              ) : (
                solidSurface
              )}
              <View
                pointerEvents="none"
                style={{
                  ...GLASS_SURFACE_STYLE,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: shellRimColor,
                }}
              />
              <ComposerAttachments
                conversationId={conversationId}
                ownerRef={attachmentOwner}
              />
              <ComposerInput
                key={focusNewChatKey}
                autoFocus={autoFocus}
                defaultPlaceholder={composerPlaceholder}
              />
              <View
                className="aui-composer-action-wrapper flex-row items-center justify-between"
                style={{ minHeight: COMPOSER_CHIP }}
              >
                <View style={actionClusterStyle}>
                  <ComposerAddAttachment
                    preparing={preparingAttachment}
                    onPreparingChange={setPreparingAttachment}
                    conversationId={conversationId}
                    resetKey={attachmentSessionKey}
                    ownerRef={attachmentOwner}
                  />
                  <ComposerRemoteAgentPicker disabled={preparingAttachment} />
                </View>
                <View style={actionClusterStyle}>
                  <ComposerModelPicker disabled={preparingAttachment} />
                  {trailing}
                </View>
              </View>
            </Animated.View>
          </View>
        </ComposerPrimitive.Root>
      </ComposerMentionContext.Provider>
    );
  }

  // iOS morph: collapsed mini-player row ↔ full composer (input above, actions below).
  // One TextInput is absolutely positioned so keyboard drag never remounts it.
  // The @ menu sits on the outer overflow-visible frame so the shell clip
  // does not hide it.
  return (
    <ComposerMentionContext.Provider value={mentionApi}>
      <ComposerInputHeightContext.Provider value={expandedHeight}>
        <Animated.ScrollView
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="always"
          // A bouncing scroll view otherwise waits, then cancels the + / send
          // press. Buttons must win a stationary tap; drag-to-dismiss still
          // starts on the shell around them.
          {...({ delaysContentTouches: false } as object)}
          canCancelContentTouches={false}
          alwaysBounceVertical
          bounces
          scrollsToTop={false}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          directionalLockEnabled
          onScroll={onDismissScroll}
          onScrollEndDrag={onDismissScrollEndDrag}
          // Do not clip the hold-grow or the drop shadow against the dock.
          style={{ overflow: "visible" }}
        >
          <Animated.View style={dismissPinStyle}>
            <ComposerPrimitive.Root className="aui-composer-root w-full">
              <Animated.View
                style={[
                  {
                    overflow: "visible",
                    borderRadius: COMPOSER_SHELL_RADIUS,
                    borderCurve: "continuous",
                  },
                  glassShadow,
                  outerPressStyle,
                ]}
              >
                {mentionMenuNode}
                <Animated.View
                  className="aui-composer-shell relative"
                  style={[COMPOSER_SHELL_STYLE, shellStyle]}
                  onTouchStart={holdEnabled ? beginHold : undefined}
                  onTouchEnd={holdEnabled ? clearHold : undefined}
                  onTouchCancel={holdEnabled ? clearHold : undefined}
                >
                  {showGlass ? (
                    <GlassView
                      pointerEvents="none"
                      glassEffectStyle="regular"
                      tintColor={glassTint}
                      isInteractive
                      style={GLASS_SURFACE_STYLE}
                    />
                  ) : (
                    solidSurface
                  )}
                  <View
                    pointerEvents="none"
                    style={{
                      ...GLASS_SURFACE_STYLE,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: shellRimColor,
                    }}
                  />
                  <ComposerAttachments
                    conversationId={conversationId}
                    ownerRef={attachmentOwner}
                  />
                  <View collapsable={false}>
                    <Animated.View
                      pointerEvents="none"
                      style={inputSpacerStyle}
                    />
                    <Animated.View
                      pointerEvents="box-none"
                      className="aui-composer-action-wrapper flex-row items-center"
                      style={actionRowStyle}
                    >
                      <View style={actionClusterStyle}>
                        <ComposerAddAttachment
                          preparing={preparingAttachment}
                          onPreparingChange={setPreparingAttachment}
                          conversationId={conversationId}
                          resetKey={attachmentSessionKey}
                          ownerRef={attachmentOwner}
                        />
                        <ComposerRemoteAgentPicker
                          disabled={preparingAttachment}
                        />
                      </View>
                      <View
                        pointerEvents="none"
                        style={{ flexGrow: 1, flexBasis: 0, minWidth: 8 }}
                      />
                      <View style={actionClusterStyle}>
                        <Animated.View
                          style={modelPickerStyle}
                          pointerEvents={composerOpen ? "box-none" : "none"}
                          accessibilityElementsHidden={!composerOpen}
                          importantForAccessibility={
                            composerOpen ? "auto" : "no-hide-descendants"
                          }
                        >
                          <ComposerModelPicker
                            disabled={preparingAttachment}
                          />
                        </Animated.View>
                        {trailing}
                      </View>
                    </Animated.View>
                    <Animated.View style={inputFrameStyle}>
                      <ComposerInput
                        key={focusNewChatKey}
                        autoFocus={autoFocus}
                        defaultPlaceholder={composerPlaceholder}
                      />
                    </Animated.View>
                  </View>
                </Animated.View>
              </Animated.View>
            </ComposerPrimitive.Root>
          </Animated.View>
        </Animated.ScrollView>
      </ComposerInputHeightContext.Provider>
    </ComposerMentionContext.Provider>
  );
};
