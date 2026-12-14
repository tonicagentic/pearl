import {
  composerControlHitSlop,
  iconButtonHitSlop,
} from "@/components/assistant-ui/elements/icon-button";
import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { resolveComposerTrailingMode } from "@/src/composer-hitl";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import * as Haptics from "expo-haptics";
import { ArrowUpIcon } from "@/components/ui/icons";
import { useEffect, useRef, type FC } from "react";
import { Pressable as GesturePressable } from "react-native-gesture-handler";
import { Platform, Pressable, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import {
  COMPOSER_CHIP,
  COMPOSER_HOLD_SPRING,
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
  const disabled = !showCancel && (preparingAttachment || (isIos && !canSend));
  const targetOpacity = !showCancel && (disabled || isEmpty) ? 0.35 : 1;
  const opacity = useSharedValue(targetOpacity);
  const pressed = useSharedValue(0);
  const cancelAtPressIn = useRef<boolean | null>(null);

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

  // Keep one target and one circle mounted; only the glyph and action change.
  return (
    <View
      className="flex-row items-center justify-center"
      style={isIos ? chipStyle : undefined}
      // A long press here isn't a hold on the surrounding composer shell.
      onTouchStart={isIos ? (event) => event.stopPropagation() : undefined}
    >
      <Control
        accessibilityRole="button"
        accessibilityLabel={
          !showCancel
            ? "Send message"
            : isSending ? "Cancel sending" : "Stop generating"
        }
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={isIos ? composerControlHitSlop : iconButtonHitSlop}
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
          // Quick and durable sends tick when the optimistic bubble lands.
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
            isIos ? "size-9 items-center justify-center rounded-full bg-primary" : undefined
          }
          style={feedback}
        >
          {showCancel ? (
            <View
              className={cn(
                "aui-composer-cancel-icon size-3 bg-primary-foreground",
                isIos ? "rounded-[2.5px]" : "rounded-[2px]",
              )}
            />
          ) : (
            <Icon
              as={ArrowUpIcon}
              className={cn(
                "aui-composer-send-icon text-primary-foreground",
                isIos ? "size-5" : "size-4",
              )}
              strokeWidth={isIos ? 2.2 : undefined}
            />
          )}
        </Animated.View>
      </Control>
    </View>
  );
};