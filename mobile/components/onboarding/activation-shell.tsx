import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, {
  FadeInDown,
  FadeOut,
  useReducedMotion,
} from "react-native-reanimated";

import { PearlIcon } from "@/components/pearl-icon";
import {
  usePearlForeground,
  usePearlHairlineBorder,
  usePearlScreenBackground,
} from "@/src/navigation-theme";
import {
  ACTIVATION_MOTION,
  ACTIVATION_STEPS,
  type ActivationStep,
} from "@/src/onboarding-motion";

export function ActivationShell({
  step,
  children,
  footer,
}: {
  readonly step: ActivationStep;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const backgroundColor = usePearlScreenBackground();
  const foregroundColor = usePearlForeground();
  const borderColor = usePearlHairlineBorder();

  const stepIndex = ACTIVATION_STEPS.indexOf(step);

  const scene = (
    <Animated.View
      key={step}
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
      style={step === "character" ? styles.flex : styles.scene}
    >
      {children}
    </Animated.View>
  );
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.flex, { backgroundColor }]}>
      <SafeAreaView style={styles.flex}>
        <View style={styles.header}>
          <PearlIcon size={28} color={foregroundColor} />
          <View
            accessibilityLabel={`Onboarding step ${stepIndex + 1} of ${ACTIVATION_STEPS.length}`}
            style={styles.progress}
          >
            {ACTIVATION_STEPS.map((segment, index) => (
              <View
                key={segment}
                style={[
                  styles.progressSegment,
                  {
                    backgroundColor:
                      index <= stepIndex
                        ? foregroundColor
                        : borderColor,
                  },
                ]}
              />
            ))}
          </View>
        </View>

        {/* The editor scrolls its controls independently of the preview. */}
        {step === "character" ? scene : (
          <ScrollView
            key={step}
            bounces={false}
            contentContainerStyle={[
              styles.scrollContent,
              step === "name" && styles.nameContent,
            ]}
            style={styles.flex}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {scene}
          </ScrollView>
        )}

        {footer && <View style={styles.footer}>{footer}</View>}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  scrollContent: {
    flexGrow: 1,
    justifyContent: "flex-start",
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 24,
  },
  nameContent: {
    justifyContent: "center",
    paddingTop: 24,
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
    paddingBottom: 14,
    gap: 8,
  },
});
