import {
  composerControlHitSlop,
  iconButtonHitSlop,
} from "@/components/assistant-ui/elements/icon-button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { resolveComposerTrailingMode } from "@/src/composer-hitl";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import * as Haptics from "expo-haptics";
import { ArrowUpIcon } from "lucide-react-native";
import { useEffect, type FC, type ReactNode } from "react";
import { Pressable as GesturePressable } from "react-native-gesture-handler";
import { Platform, Pressable, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import {
  COMPOSER_CHIP,
  COMPOSER_HOLD_SPRING,
} from "@/components/assistant-ui/elements/composer-morph";

const iosComposerHitSlop = composerControlHitSlop;

const PRESS_SPRING = COMPOSER_HOLD_SPRING;

const lightImpact = () => {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};

const ComposerCircleButton: FC<{
  accessibilityLabel: string;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
  className?: string;
  sendActiveOpacity?: SharedValue<number>;
}> = ({
  accessibilityLabel,
  disabled,
  onPress,
  children,
  className,
  sendActiveOpacity,
}) => {
  const isIos = Platform.OS === "ios";
  const Control = isIos ? GesturePressable : Pressable;
  const pressed = useSharedValue(0);
  const scaleStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: interpolate(pressed.value, [0, 1], [1, 0.92]),
      },
    ],
  }));
  const sendOpacityStyle = useAnimatedStyle(() =>
    sendActiveOpacity
      ? { opacity: sendActiveOpacity.value }
      : {},
  );

  const controlStyle = isIos
    ? {
        width: COMPOSER_CHIP,
        height: COMPOSER_CHIP,
        alignItems: "center" as const,
        justifyContent: "center" as const,
      }
    : undefined;

  return (
    <Control
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      hitSlop={isIos ? iosComposerHitSlop : iconButtonHitSlop}
      onPressIn={() => {
        pressed.value = withSpring(1, PRESS_SPRING);
      }}
      onPressOut={() => {
        pressed.value = withSpring(0, PRESS_SPRING);
      }}
      onPress={() => {
        lightImpact();
        onPress();
      }}
      className={className}
      style={controlStyle}
    >
      <Animated.View style={[scaleStyle, sendActiveOpacity ? sendOpacityStyle : undefined]}>
        {children}
      </Animated.View>
    </Control>
  );
};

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
  const { showSendOrLive, showCancel } = resolveComposerTrailingMode({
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

  const sendActive = canSend && !preparingAttachment;
  const sendOpacity = useSharedValue(sendActive && !isEmpty ? 1 : 0.35);

  useEffect(() => {
    const target =
      preparingAttachment || (isIos && !canSend) || isEmpty ? 0.35 : 1;
    sendOpacity.value = withTiming(target, { duration: 200 });
  }, [canSend, isEmpty, isIos, preparingAttachment, sendOpacity]);

  const sendDisabled = preparingAttachment || (isIos && !canSend);

  return (
    <View
      className="flex-row items-center justify-center"
      style={
        isIos
          ? { width: COMPOSER_CHIP, height: COMPOSER_CHIP }
          : undefined
      }
    >
      {showSendOrLive ? (
        <ComposerCircleButton
          accessibilityLabel="Send message"
          disabled={sendDisabled}
          sendActiveOpacity={sendOpacity}
          onPress={() => {
            const shouldDismiss = canSend;
            aui.composer.send();
            if (shouldDismiss) onSend?.();
          }}
          className={cn(
            "aui-composer-send items-center justify-center",
            isIos
              ? "size-9"
              : "bg-primary active:bg-primary/90 size-11 rounded-full disabled:opacity-50",
          )}
        >
          {isIos ? (
            <View className="size-9 items-center justify-center rounded-full bg-primary">
              <Icon
                as={ArrowUpIcon}
                className="aui-composer-send-icon size-5 text-primary-foreground"
                strokeWidth={2.2}
              />
            </View>
          ) : (
            <Icon
              as={ArrowUpIcon}
              className="aui-composer-send-icon text-primary-foreground size-4"
            />
          )}
        </ComposerCircleButton>
      ) : null}
      {showCancel ? (
        <ComposerCircleButton
          accessibilityLabel={
            isSending ? "Cancel sending" : "Stop generating"
          }
          onPress={() => {
            aui.composer.cancel();
          }}
          className={cn(
            "aui-composer-cancel items-center justify-center",
            isIos
              ? "size-9"
              : "bg-primary active:bg-primary/90 size-11 rounded-full",
          )}
        >
          {isIos ? (
            <View className="size-9 items-center justify-center rounded-full bg-primary">
              <View className="aui-composer-cancel-icon size-3 rounded-[2.5px] bg-primary-foreground" />
            </View>
          ) : (
            <View className="aui-composer-cancel-icon bg-primary-foreground size-3 rounded-[2px]" />
          )}
        </ComposerCircleButton>
      ) : null}
    </View>
  );
};