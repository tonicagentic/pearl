import { useState } from "react";
import { Platform } from "react-native";
import {
  runOnJS,
  useAnimatedReaction,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

import { KeyboardController, useKeyboardHandler } from "@/src/keyboard-controller";

/** Both the tab row and its separate scrim follow actual keyboard travel. */
export function useTabKeyboardProgress() {
  const ios = Platform.OS === "ios";
  const visible = KeyboardController.isVisible();
  const progress = useSharedValue(visible ? 1 : 0);
  const span = useSharedValue(ios && visible ? KeyboardController.state().height : 0);

  const move = (event: { height: number }) => {
    "worklet";
    // Preserve Android's existing fixed range.
    const range = ios ? Math.max(1, span.value) : 280;
    progress.value = Math.min(1, Math.max(0, event.height) / range);
  };

  useKeyboardHandler(
    {
      onStart: (event) => {
        "worklet";
        if (event.height <= 0) return;
        if (!ios) {
          progress.value = 1;
          return;
        }
        // iOS reports a destination, never a visible frame. A resize of an
        // open keyboard should keep the bar hidden throughout the change.
        span.value = progress.value === 1 && span.value > 0
          ? Math.min(span.value, event.height)
          : event.height;
      },
      onMove: move,
      onInteractive: move,
      onEnd: (event) => {
        "worklet";
        if (ios && event.height > 0) span.value = event.height;
        progress.value = event.height > 0 ? 1 : 0;
      },
    },
    [ios, progress, span],
  );

  return progress;
}

/** Bridge only the covered/uncovered edges, never individual drag frames. */
export function useKeyboardCovered(travel: SharedValue<number>) {
  const [covered, setCovered] = useState(() => KeyboardController.isVisible());
  useAnimatedReaction(
    () => travel.value > 0,
    (next, previous) => {
      if (next !== previous) runOnJS(setCovered)(next);
    },
  );
  return covered;
}
