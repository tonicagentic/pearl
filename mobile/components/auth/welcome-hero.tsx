import { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";

import { AnimatedPearlSymbol } from "@/components/animated-pearl-symbol";
import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { PEARL_LAUNCH_SYMBOL_SIZE } from "@/src/pearl-motion";
import { usePearlForeground } from "@/src/navigation-theme";
import { shouldAnimateWelcomeHero } from "@/src/welcome-hero-motion";

export function WelcomeHero({
  appearance = "default",
  busy = false,
}: {
  readonly appearance?: "default" | "launch";
  readonly busy?: boolean;
}) {
  const motion = useMotion();
  const themedForeground = usePearlForeground();
  const foreground = appearance === "launch" ? "#FFFFFF" : themedForeground;
  const [active, setActive] = useState(AppState.currentState === "active");
  const animate = shouldAnimateWelcomeHero({ motion, active, busy });

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      setActive(status === "active");
    });
    return () => subscription.remove();
  }, []);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Pearl"
      style={styles.stage}
    >
      <View style={styles.mark}>
        <AnimatedPearlSymbol
          animate={animate}
          size={PEARL_LAUNCH_SYMBOL_SIZE}
          color={foreground}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  mark: {
    alignItems: "center",
    justifyContent: "center",
  },
});
