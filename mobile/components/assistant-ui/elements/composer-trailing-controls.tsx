import {
  composerControlHitSlopInsets,
  iconButtonHitSlop,
} from "@/components/assistant-ui/elements/icon-button";
import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { resolveComposerTrailingMode } from "@/src/composer-hitl";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import * as Haptics from "expo-haptics";
import { SendIcon, StopIcon } from "@/components/ui/icons";
import { useEffect, useRef, type FC } from "react";
import { Pressable as GesturePressable } from "react-native-gesture-handler";
import { Platform, Pressable, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import {
  COMPOSER_CHIP,
  COMPOSER_HOLD_SPRING,
  COMPOSER_PRESENCE_TIMING,
  COMPOSER_ROW_GAP,
} from "@/components/assistant-ui/elements/composer-morph";

const lightImpact = () => {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};

const chipStyle = {
  width: COMPOSER_CHIP,
  height: COMPOSER_CHIP,
  alignItems: "center",
  justifyContent: "center",
} as const;

export const ComposerTrailingControls: FC<{
  preparingAttachment: boolean;
  textReplyPending?: boolean;
  hitlPending?: boolean;
  onSend?: () => void;
}> = ({
  preparingAttachment,
  textReplyPending = false,
  hitlPending,
  onSend,
}) => {
  // The stop control only cancels the send while no run it could stop is going.
  const isSending = useAuiState(
    (s) =>
      s.composer.submission !== undefined &&
      !(s.thread.isRunning && s.thread.capabilities.cancel),
  );
  const hitlOpen = hitlPending ?? false;
  const canSend = useAuiState(
    (s) =>
      !s.composer.isEmpty &&
      s.composer.canSend &&
      (!s.thread.isRunning ||
        s.thread.capabilities.queue ||
        s.thread.voice !== undefined ||
        textReplyPending ||
        hitlOpen),
  );
  const isEmpty = useAuiState((s) => s.composer.isEmpty);
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const hasSubmission = useAuiState((s) => s.composer.submission !== undefined);
  const { showCancel } = resolveComposerTrailingMode({
    textReplyPending,
    hitlPending: hitlOpen,
    composerEmpty: isEmpty,
    canSend,
    isRunning,
    hasVoice: false,
    hasSubmission,
  });
  const isIos = Platform.OS === "ios";
  const aui = useAui();
  const textAnswer = useAuiState(
    (s) => textReplyPending && s.composer.attachments.length === 0,
  );
  const motion = useMotion();
  const animate = !isIos || motion;
  const Control = isIos ? GesturePressable : Pressable;
  const disabled = !showCancel && (preparingAttachment || !canSend);
  const targetOpacity = !showCancel && (disabled || isEmpty) ? 0.35 : 1;
  const opacity = useSharedValue(targetOpacity);
  const pressed = useSharedValue(0);
  const cancelAtPressIn = useRef<boolean | null>(null);

  // Slide-in presence: the send target only exists in the row while the
  // composer is sendable (text or an attachment). The stop target keeps its
  // always-mounted behavior — a running turn must never lose its cancel.
  const sendable = showCancel || !isEmpty;
  const presence = useSharedValue(sendable ? 1 : 0);

  useEffect(() => {
    presence.value =
      animate && !showCancel
        ? withTiming(sendable ? 1 : 0, COMPOSER_PRESENCE_TIMING)
        : sendable
          ? 1
          : 0;
  }, [animate, presence, sendable, showCancel]);

  useEffect(() => {
    if (disabled || !animate) pressed.value = 0;
    opacity.value =
      animate && !showCancel
        ? withTiming(targetOpacity, { duration: 200 })
        : targetOpacity;
  }, [animate, disabled, opacity, pressed, showCancel, targetOpacity]);

  const feedback = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [
      { scale: animate ? interpolate(pressed.value, [0, 1], [1, 0.92]) : 1 },
    ],
  }));

  const presenceWidth = isIos ? COMPOSER_CHIP : 44;
  const shell = useAnimatedStyle(() => {
    const p = interpolate(presence.value, [0, 1], [0, 1], Extrapolation.CLAMP);
    return {
      width: interpolate(p, [0, 1], [0, presenceWidth], Extrapolation.CLAMP),
      // Cancel the cluster gap so the reclaimed space fully returns to the row.
      marginLeft: interpolate(
        p,
        [0, 1],
        [-COMPOSER_ROW_GAP, 0],
        Extrapolation.CLAMP,
      ),
      opacity: p,
    };
  });

  // Keep one target and one circle mounted; only the glyph and action change.
  return (
    <Animated.View
      pointerEvents={sendable ? "auto" : "none"}
      accessibilityElementsHidden={!sendable}
      importantForAccessibility={sendable ? "auto" : "no-hide-descendants"}
      className="flex-row items-center justify-end overflow-hidden"
      style={[shell, { height: presenceWidth }]}
      // A long press here isn't a hold on the surrounding composer shell.
      onTouchStart={isIos ? (event) => event.stopPropagation() : undefined}
    >
      <View
        className="items-center justify-center"
        style={isIos ? chipStyle : { width: 44, height: 44 }}
      >
        <Control
          accessibilityRole="button"
          accessibilityLabel={
            !showCancel
              ? "Send message"
              : isSending
                ? "Cancel sending"
                : "Stop generating"
          }
          accessibilityState={{ disabled }}
          disabled={disabled}
          hitSlop={isIos ? composerControlHitSlopInsets : iconButtonHitSlop}
          onPressIn={() => {
            cancelAtPressIn.current = showCancel;
            if (animate) pressed.set(withSpring(1, COMPOSER_HOLD_SPRING));
          }}
          onPressOut={() => {
            if (animate) pressed.set(withSpring(0, COMPOSER_HOLD_SPRING));
          }}
          onPress={() => {
            // A run may finish under a held Stop. Never send a draft on release.
            const started = cancelAtPressIn.current;
            cancelAtPressIn.current = null;
            if (disabled || (started != null && started !== showCancel)) return;
            // Sends tick when the optimistic bubble lands.
            // Stop and text-only answers don't create a bubble.
            if (!isIos || showCancel || textAnswer) lightImpact();
            if (showCancel) {
              aui.composer.cancel();
              return;
            }
            aui.composer.send();
            if (canSend) onSend?.();
          }}
          className={cn(
            showCancel ? "aui-composer-cancel" : "aui-composer-send",
            "items-center justify-center",
            isIos
              ? "size-9"
              : "bg-primary active:bg-primary/90 size-11 rounded-full disabled:opacity-50",
          )}
          style={isIos ? chipStyle : undefined}
        >
          <Animated.View
            className={
              isIos
                ? "size-9 items-center justify-center rounded-full bg-primary"
                : undefined
            }
            style={feedback}
          >
            {showCancel ? (
              <Icon
                as={StopIcon}
                className="aui-composer-cancel-icon size-4 text-primary-foreground"
              />
            ) : (
              <Icon
                as={SendIcon}
                className={cn(
                  "aui-composer-send-icon text-primary-foreground",
                  isIos ? "size-5" : "size-4",
                )}
              />
            )}
          </Animated.View>
        </Control>
      </View>
    </Animated.View>
  );
};
