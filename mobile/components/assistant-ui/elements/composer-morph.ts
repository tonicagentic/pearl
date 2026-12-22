import { Easing, Extrapolation, interpolate } from "react-native-reanimated";

/** Side/bottom float for the iOS composer dock (expanded width). */
export const COMPOSER_EDGE = 12;
/** Collapsed side inset — wide ChatGPT-style capsule aligned with screen margins. */
export const COMPOSER_MINIMIZED_EDGE = 16;
/** Horizontal inner padding inside the composer shell. */
export const COMPOSER_SHELL_PAD_X = 10;
/** Idle (keyboard closed) tuck: sit nearer the home indicator than the expanded float. */
export const COMPOSER_MINIMIZED_BOTTOM_GAP = 4;
/** Keyboard height range that morphs minimized ↔ expanded chrome (follows interactive drag). */
export const COMPOSER_MORPH_RANGE = 120;
/** Control chip diameter (+, remote agent, Send/Stop). */
export const COMPOSER_CHIP = 36;
export const COMPOSER_ROW_GAP = 6;
/** Collapsed field/row height — match the + / Send chips for vertical centering. */
export const COMPOSER_MIN_INPUT = COMPOSER_CHIP;
/**
 * Collapsed in-row height — Apple Music album-art well (~44pt); chips stay
 * {@link COMPOSER_CHIP} and center inside this row.
 */
export const COMPOSER_COLLAPSED_ROW_HEIGHT = 44;
/**
 * Collapsed capsule height — Apple Music now-playing mini bar parity (52pt).
 */
export const COMPOSER_COLLAPSED_SHELL_HEIGHT = 52;
export const COMPOSER_COLLAPSED_SHELL_PAD_Y =
  (COMPOSER_COLLAPSED_SHELL_HEIGHT - COMPOSER_COLLAPSED_ROW_HEIGHT) / 2;
/** Stadium cap radius — matches {@link COMPOSER_COLLAPSED_SHELL_HEIGHT} at rest. */
export const COMPOSER_SHELL_RADIUS = COMPOSER_COLLAPSED_SHELL_HEIGHT / 2;
const COMPOSER_TEXT_LINE_HEIGHT = 22;
/** 17px / 22 leading centered in the collapsed row (44pt well). */
export const COMPOSER_COLLAPSED_INPUT_PAD_Y =
  (COMPOSER_COLLAPSED_ROW_HEIGHT - COMPOSER_TEXT_LINE_HEIGHT) / 2;
/** Expanded single-line pad inside {@link COMPOSER_MIN_INPUT}. */
export const COMPOSER_EXPANDED_INPUT_PAD_Y =
  (COMPOSER_MIN_INPUT - COMPOSER_TEXT_LINE_HEIGHT) / 2;
/** One line + compact pad — keep tight to the action row when empty. */
export const COMPOSER_EXPANDED_INPUT_MIN = 34;
export const COMPOSER_EXPANDED_INPUT_MAX = 192;
/** Delay horizontal placeholder/input shift until vertical expansion clears the + button. */
export const COMPOSER_INPUT_SHIFT_START = 0.35;
export const COMPOSER_INPUT_SHIFT_END = 0.92;
/** Approx width of one label character at the composer type size. */
const COMPOSER_CHAR_WIDTH = 8.4;
/** Line height for `leading-[22px]` plus compact vertical pad. */
const COMPOSER_LINE_HEIGHT = 22;
const COMPOSER_LINE_PAD = 12;

/**
 * Expanded input height from wrapped line count. Own this instead of iOS
 * content-size events — those report the current frame and fight shrink.
 */
export function estimateComposerInputHeight(options: {
  readonly text: string;
  readonly windowWidth: number;
  readonly hasChips?: boolean;
}): { readonly height: number; readonly lines: number } {
  const inputWidth = Math.max(
    160,
    options.windowWidth - COMPOSER_EDGE * 2 - COMPOSER_SHELL_PAD_X * 2 - 16,
  );
  const charsPerLine = Math.max(12, Math.floor(inputWidth / COMPOSER_CHAR_WIDTH));
  let lines = options.hasChips ? 1 : 0;
  for (const line of options.text.split("\n")) {
    lines += Math.max(1, Math.ceil(line.length / charsPerLine));
  }
  const height = Math.min(
    COMPOSER_EXPANDED_INPUT_MAX,
    Math.max(
      COMPOSER_EXPANDED_INPUT_MIN,
      lines * COMPOSER_LINE_HEIGHT + COMPOSER_LINE_PAD,
    ),
  );
  return { height, lines };
}

/** Line-count changes ease instead of snapping the shell. */
export const COMPOSER_SIZE_TIMING = {
  duration: 200,
  easing: Easing.out(Easing.cubic),
} as const;
export const COMPOSER_SHELL_STYLE = {
  borderRadius: COMPOSER_SHELL_RADIUS,
  borderCurve: "continuous",
  // Clip GlassView to one continuous corner — without this the glass surface
  // and shell radius anti-alias as a double edge at the pill corners.
  overflow: "hidden",
} as const;
/**
 * Same lift as the system liquid-glass controls (nav back button, scroll-to-bottom).
 * Drawn on the outer wrapper so the corner clip does not cut it off.
 */
export const LIQUID_GLASS_SHADOW_LIGHT = {
  boxShadow: "0px 2px 8px rgba(0, 0, 0, 0.08)",
} as const;
export const LIQUID_GLASS_SHADOW_DARK = {
  boxShadow: "0px 2px 10px rgba(0, 0, 0, 0.22)",
} as const;
/**
 * Soft diffuse ambient shadow for the floating ChatGPT-style composer pill,
 * HITL tray, and @mention menu.
 */
export const COMPOSER_SHADOW_LIGHT = {
  boxShadow:
    "0px 6px 24px rgba(0, 0, 0, 0.09), 0px 2px 6px rgba(0, 0, 0, 0.04)",
} as const;
export const COMPOSER_SHADOW_DARK = {
  boxShadow:
    "0px 8px 26px rgba(0, 0, 0, 0.38), 0px 2px 6px rgba(0, 0, 0, 0.20)",
} as const;
export const GLASS_SURFACE_STYLE = {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  ...COMPOSER_SHELL_STYLE,
} as const;
export const COMPOSER_HOLD_SPRING = { damping: 22, stiffness: 420 } as const;
/**
 * Send-target presence. Timing, not a spring: springs overshoot the width,
 * which clips the disc mid-flight and drags the model chip back and forth
 * while the row re-settles. Monotonic ease-out = one smooth glide each way.
 */
export const COMPOSER_PRESENCE_TIMING = {
  duration: 200,
  easing: Easing.out(Easing.cubic),
} as const;

/** Hold full chrome through a native menu; menus do not report dismiss. */
export const COMPOSER_MENU_HOLD_MS = 2500;
/** After blur, collapse sticky once menus have had a beat to open. */
export const COMPOSER_BLUR_COLLAPSE_MS = 450;

/** 0 = minimized, 1 = expanded. Tracks the finger across the whole keyboard travel. */
export function composerKeyboardProgress(
  keyboardHeight: number,
  span: number,
): number {
  "worklet";
  const range = Math.max(span, COMPOSER_MORPH_RANGE);
  return interpolate(keyboardHeight, [0, range], [0, 1], Extrapolation.CLAMP);
}

/** Expanded press grow. Fades out through halfway so the width does not pop. */
export function composerPressBump(
  progress: number,
  pressed: number,
  enabled: boolean,
): number {
  "worklet";
  if (!enabled) return 1;
  const amount = interpolate(
    progress,
    [0.5, 1],
    [0, Math.min(pressed, 1)],
    Extrapolation.CLAMP,
  );
  return 1 + amount * 0.02;
}

/** Pressed shell shrink. Fades in below halfway so it does not pop the width. */
export function composerHoldScale(
  progress: number,
  pressed: number,
  enabled: boolean,
): number {
  "worklet";
  if (!enabled) return 1;
  const pressAmount = interpolate(
    progress,
    [0.5, 0],
    [0, Math.min(pressed, 1)],
    Extrapolation.CLAMP,
  );
  return 1 - pressAmount * 0.025;
}

/** Side inset. Separate from keyboard progress so the shrink can ease out. */
export function composerWidthProgress(
  widthProgress: number,
  stickyExpanded: number,
  textExpanded: number,
): number {
  "worklet";
  return Math.max(widthProgress, stickyExpanded, textExpanded);
}

/** Chrome morph: keyboard progress, held open while sticky after menus steal focus. */
export function composerChromeProgress(
  keyboardHeight: number,
  stickyExpanded: number,
  span: number,
  textExpanded = 0,
): number {
  "worklet";
  return Math.max(
    composerKeyboardProgress(keyboardHeight, span),
    stickyExpanded,
    textExpanded,
  );
}

/**
 * Input width & horizontal offset across the morph.
 * Delays the horizontal shift until `COMPOSER_INPUT_SHIFT_START` so the pill
 * opens vertically before "Ask Pearl" glides smoothly left with an S-curve.
 */
export function composerInputWidth(
  windowWidth: number,
  progress: number,
): {
  left: number;
  width: number;
} {
  "worklet";
  const shellPad = COMPOSER_SHELL_PAD_X * 2;
  const expanded = Math.max(0, windowWidth - COMPOSER_EDGE * 2 - shellPad);
  const collapsed = Math.max(
    0,
    windowWidth - COMPOSER_MINIMIZED_EDGE * 2 - shellPad,
  );
  const shellWidth = interpolate(
    progress,
    [0, 1],
    [collapsed, expanded],
    Extrapolation.CLAMP,
  );
  const rawShift = interpolate(
    progress,
    [COMPOSER_INPUT_SHIFT_START, COMPOSER_INPUT_SHIFT_END],
    [0, 1],
    Extrapolation.CLAMP,
  );
  const shift = rawShift * rawShift * (3 - 2 * rawShift);
  const chipAllowance = (COMPOSER_CHIP * 2 + COMPOSER_ROW_GAP * 2) * (1 - shift);
  return {
    left: interpolate(
      shift,
      [0, 1],
      [COMPOSER_CHIP + COMPOSER_ROW_GAP, 0],
      Extrapolation.CLAMP,
    ),
    width: Math.max(0, shellWidth - chipAllowance),
  };
}

/**
 * The delayed horizontal glide clears the + button vertically before moving,
 * so the placeholder can stay at steady full opacity with zero blink/flicker.
 */
export function composerPlaceholderOpacity(_progress: number): number {
  "worklet";
  return 1;
}
