import {
  COMPOSER_MINIMIZED_BOTTOM_GAP,
  COMPOSER_MIN_INPUT,
} from "@/components/assistant-ui/elements/composer-morph";
import { Platform } from "react-native";

/** Clearance for UI floating above Pearl's route-backed custom tab row. */
export const NATIVE_TAB_BAR_CLEARANCE = 56;

/** Shared dissolve length for floating bottom chrome. */
export const BOTTOM_CHROME_FADE = 48;

/** Visual gap between a floating composer and the native tab bar. */
export const NATIVE_TAB_COMPOSER_GAP = 10;

const COLLAPSED_COMPOSER_HEIGHT = 10 + COMPOSER_MIN_INPUT + 10;

export function nativeTabOverlayClearance(
  _platform: typeof Platform.OS = Platform.OS,
): number {
  return NATIVE_TAB_BAR_CLEARANCE;
}

export function nativeTabFloatingBottom(
  bottomInset: number,
  platform: typeof Platform.OS = Platform.OS,
): number {
  return Math.max(bottomInset, 8) + nativeTabOverlayClearance(platform);
}

export function composerFrostSolidHeight(
  bottomInset: number,
  nativeTabClearance: number,
  fadeLength: number,
): number {
  const composerBottom =
    nativeTabClearance > 0
      ? Math.max(bottomInset, 8) +
        nativeTabClearance +
        NATIVE_TAB_COMPOSER_GAP
      : Math.max(COMPOSER_MINIMIZED_BOTTOM_GAP, bottomInset - 8);
  const composerMid = composerBottom + COLLAPSED_COMPOSER_HEIGHT / 2;
  const minSolid =
    nativeTabClearance > 0
      ? Math.max(bottomInset, 8) + nativeTabClearance
      : 0;
  return Math.max(minSolid, composerMid - fadeLength / 2);
}
