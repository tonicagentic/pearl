import { useIsFocused } from "expo-router";
import { Component, lazy, memo, Suspense, useEffect, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { AppState, PixelRatio, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import Svg, { Ellipse, Path } from "react-native-svg";
import { PEARL_SYMBOL } from "@/lib/brand/pearl-paths";
import { colors } from "@/lib/pearl-character/config";
import type { CharacterProps, PearlRenderer, RenderState } from "@/lib/pearl-character/renderer";
import { usePearlCharacter } from "./provider";

function Unavailable({ onError }: { onError: () => void }) {
  useEffect(onError, [onError]);
  return null;
}

const Surface = lazy<ComponentType<ComponentProps<typeof import("./surface").default>>>(async () =>
  (await import("./load-surface")).default ?? { default: Unavailable });

// Keep chat usable when the graphics module can't load or the native view
// itself can't be created.
class GraphicsBoundary extends Component<{ children: ReactNode; onError(): void }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export const PearlCharacter = memo(function PearlCharacter({
  size, character, phase = "idle", interactive = false,
}: CharacterProps) {
  const saved = usePearlCharacter();
  const appearance = character ?? saved.character;
  const focused = useIsFocused();
  const still = useReducedMotion();
  const [active, setActive] = useState(AppState.currentState === "active");
  const [failed, setFailed] = useState(false);
  const engine = useRef<Pick<PearlRenderer, "turn" | "react"> | null>(null);
  const start = useRef(0);
  const moved = useRef(false);
  // Supersample only as much as the small preview needs. High-DPI devices
  // otherwise draw almost a million pixels for a 288-point character.
  const displaySize = Math.min(size, 448 / PixelRatio.get());
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (value) => setActive(value === "active"));
    return () => subscription.remove();
  }, []);
  const state: RenderState = {
    character: appearance, seed: saved.seed, phase, active, still, compact: size < 80,
  };
  const fallback = (
    <Svg width={size * 0.72} height={size * 0.72} viewBox={PEARL_SYMBOL.viewBox}>
      <Path d={PEARL_SYMBOL.d} fill={colors[appearance.color]} stroke="#8883" strokeWidth={3} />
      <Ellipse cx={168} cy={159} rx={18} ry={27} />
      <Ellipse cx={246} cy={159} rx={18} ry={27} />
    </Svg>
  );
  return (
    <View
      style={[styles.frame, { width: size, height: size }]}
      accessible={interactive}
      accessibilityRole={interactive ? "button" : undefined}
      accessibilityLabel={interactive ? "Play with Pearl" : undefined}
      onAccessibilityTap={() => engine.current?.react()}
      pointerEvents={interactive ? "auto" : "none"}
      onStartShouldSetResponder={() => interactive}
      onResponderGrant={(event) => {
        start.current = event.nativeEvent.pageX;
        moved.current = false;
      }}
      onResponderMove={(event) => {
        const dx = event.nativeEvent.pageX - start.current;
        if (Math.abs(dx) > 4) moved.current = true;
        engine.current?.turn(dx * 2 / size);
      }}
      onResponderRelease={() => {
        engine.current?.turn(0);
        if (!moved.current) engine.current?.react();
      }}
      onResponderTerminate={() => engine.current?.turn(0)}
    >
      {failed || !focused ? fallback : (
        <GraphicsBoundary onError={() => setFailed(true)}>
          <Suspense fallback={fallback}>
            <Surface
              key={displaySize}
              ref={engine}
              state={state}
              size={displaySize}
              scale={size / displaySize}
              onError={() => setFailed(true)}
            />
          </Suspense>
        </GraphicsBoundary>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
