import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  FadeInDown,
  FadeOut,
  useReducedMotion,
} from "react-native-reanimated";

import { PearlIcon } from "@/components/pearl-icon";
import { Text } from "@/components/ui/text";
import type { OnboardingStep } from "@/lib/onboarding/catalog";
import { KeyboardStickyView } from "@/src/keyboard-controller";
import {
  usePearlForeground,
  usePearlHairlineBorder,
  usePearlScreenBackground,
} from "@/src/navigation-theme";
import {
  ACTIVATION_MOTION,
  ACTIVATION_PROGRESS,
} from "@/src/onboarding-motion";

export function ActivationShell({
  step,
  sceneKey,
  allowScroll = false,
  onSkipTour,
  children,
  footer,
}: {
  readonly step: OnboardingStep;
  readonly sceneKey: string;
  readonly allowScroll?: boolean;
  readonly onSkipTour?: () => void;
  readonly children: ReactNode;
  readonly footer: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const foregroundColor = usePearlForeground();
  const borderColor = usePearlHairlineBorder();

  const scene = (
    <Animated.View
      key={sceneKey}
      testID={`activation-step-${step}`}
      entering={
        reduceMotion
          ? undefined
          : FadeInDown.duration(ACTIVATION_MOTION.enterMs)
      }
      exiting={
        reduceMotion
          ? undefined
          : FadeOut.duration(ACTIVATION_MOTION.exitMs)
      }
      style={styles.scene}
    >
      {children}
    </Animated.View>
  );
  const footerContent = (
    <View
      style={[
        styles.footer,
        { paddingBottom: Math.max(insets.bottom, 14) },
      ]}
    >
      {footer}
    </View>
  );

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <View style={styles.header}>
          <PearlIcon size={28} color={foregroundColor} />
          <View
            accessibilityLabel={`Onboarding step ${ACTIVATION_PROGRESS[step] + 1} of 5`}
            style={styles.progress}
          >
            {[0, 1, 2, 3, 4].map((index) => (
              <View
                key={index}
                style={[
                  styles.progressSegment,
                  {
                    backgroundColor:
                      index <= ACTIVATION_PROGRESS[step]
                        ? foregroundColor
                        : borderColor,
                  },
                ]}
              />
            ))}
          </View>
          <View style={styles.headerAction}>
            {onSkipTour ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={onSkipTour}
                style={({ pressed }) => pressed && styles.pressed}
              >
                <Text variant="secondary" tone="muted" weight="medium">
                  Skip
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {allowScroll ? (
          <ScrollView
            bounces={false}
            contentContainerStyle={styles.scrollContent}
            style={styles.flex}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {scene}
          </ScrollView>
        ) : (
          <View style={styles.fixedContent}>{scene}</View>
        )}

        {step === "name" ? (
          <KeyboardStickyView offset={{ opened: insets.bottom + 6 }}>
            {footerContent}
          </KeyboardStickyView>
        ) : (
          footerContent
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1 },
  header: {
    minHeight: 58,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  progress: {
    flex: 1,
    flexDirection: "row",
    gap: 5,
  },
  progressSegment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
  },
  headerAction: {
    width: 52,
    alignItems: "flex-end",
  },
  fixedContent: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 22,
    paddingVertical: 24,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "flex-start",
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 24,
  },
  scene: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  footer: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    minHeight: 82,
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 8,
  },
  pressed: { opacity: 0.62 },
});
