import { useMemo } from "react";
import { Platform, useColorScheme } from "react-native";
import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

/** Dark-safe fallbacks when CSS vars are briefly undefined (never light hex in dark). */
const FALLBACKS = {
  light: {
    background: "#F7F7F8",
    card: "#FFFFFF",
    foreground: "#111111",
    border: "#E5E5EA",
    muted: "#EFEFF0",
    secondary: "#EFEFF0",
    primary: "#2A9D8F",
    primaryForeground: "#FFFFFF",
    mutedForeground: "#8E8E93",
  },
  dark: {
    background: "#000000",
    card: "#212020",
    foreground: "#FFFFFF",
    border: "#2A2A2A",
    muted: "#212020",
    secondary: "#212020",
    primary: "#2A9D8F",
    primaryForeground: "#FFFFFF",
    mutedForeground: "#8E8E93",
  },
} as const;

type Scheme = keyof typeof FALLBACKS;

function resolveScheme(scheme: string | null | undefined): Scheme {
  return scheme === "dark" ? "dark" : "light";
}

export function usePearlColorScheme(): Scheme {
  return resolveScheme(useColorScheme());
}

/** Page / scene background — never falls back to `#FFFFFF` in dark mode. */
export function usePearlScreenBackground(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-background") as string | undefined;
  return token ?? FALLBACKS[scheme].background;
}

export function usePearlCardBackground(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-card") as string | undefined;
  return token ?? FALLBACKS[scheme].card;
}

export function usePearlMutedBackground(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-muted") as string | undefined;
  return token ?? FALLBACKS[scheme].muted;
}

export function usePearlSecondaryBackground(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-secondary") as string | undefined;
  return token ?? FALLBACKS[scheme].secondary;
}

/** Drawer panel surface — solid black / white so the muted scene peeks behind it. */
export function usePearlDrawerBackground(): string {
  const scheme = usePearlColorScheme();
  return scheme === "dark" ? "#000000" : "#FFFFFF";
}

/**
 * Selected-row wash on the drawer. Theme muted matches secondary, so a
 * plain muted fill would vanish — use a scheme-aware overlay instead.
 */
export function usePearlDrawerSelectedBackground(): string {
  const scheme = usePearlColorScheme();
  return scheme === "dark"
    ? "rgba(255,255,255,0.12)"
    : "rgba(0,0,0,0.06)";
}

export function usePearlForeground(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-foreground") as string | undefined;
  return token ?? FALLBACKS[scheme].foreground;
}

export function usePearlMutedForeground(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  return token ?? FALLBACKS[scheme].mutedForeground;
}

export function usePearlPrimary(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-primary") as string | undefined;
  return token ?? FALLBACKS[scheme].primary;
}

export function usePearlPrimaryForeground(): string {
  const scheme = usePearlColorScheme();
  const token = useCSSVariable("--color-primary-foreground") as
    | string
    | undefined;
  return token ?? FALLBACKS[scheme].primaryForeground;
}

/** Header back chevron / tint — stops light-system chrome flashing in dark. */
export function usePearlHeaderTint(): string {
  return usePearlForeground();
}

/** Soft press wash for drawer / list rows. */
export function usePearlPressWash(): string {
  const scheme = usePearlColorScheme();
  return scheme === "dark"
    ? "rgba(255,255,255,0.08)"
    : "rgba(0,0,0,0.04)";
}

/** Hairline border for solid glass fallbacks. */
export function usePearlHairlineBorder(): string {
  const scheme = usePearlColorScheme();
  return scheme === "dark"
    ? "rgba(255,255,255,0.12)"
    : "rgba(0,0,0,0.08)";
}

/**
 * React Navigation theme built from Pearl uniwind tokens so stack
 * `contentStyle` / cards paint dark before CSS vars settle.
 */
export function usePearlNavigationTheme(): Theme {
  const scheme = usePearlColorScheme();
  const background = usePearlScreenBackground();
  const card = usePearlCardBackground();
  const text = usePearlForeground();
  const border =
    (useCSSVariable("--color-border") as string | undefined) ??
    FALLBACKS[scheme].border;
  const primary =
    (useCSSVariable("--color-primary") as string | undefined) ??
    FALLBACKS[scheme].primary;
  const base = scheme === "dark" ? DarkTheme : DefaultTheme;

  return useMemo(
    () => ({
      ...base,
      dark: scheme === "dark",
      colors: {
        ...base.colors,
        primary,
        background,
        card,
        text,
        border,
      },
    }),
    [base, background, border, card, primary, scheme, text],
  );
}

/**
 * Shared stack `screenOptions` for nested drawer stacks.
 * On iOS omit headerStyle / headerTransparent entirely so Expo Router uses
 * the system Liquid Glass bar (`usesSystemBackground`). Android keeps a
 * solid fill. Page color lives on contentStyle only.
 *
 * `statusBarTranslucent: true` forces `headerTopInsetEnabled` in Expo Router's
 * native stack even when a drawer scene briefly reports a 0 top inset.
 */
export function usePearlStackScreenOptions() {
  const backgroundColor = usePearlScreenBackground();
  const headerTintColor = usePearlHeaderTint();
  const insets = useSafeAreaInsets();
  return useMemo(
    () => ({
      contentStyle: { backgroundColor },
      ...(Platform.OS === "ios"
        ? {}
        : { headerStyle: { backgroundColor } }),
      headerTintColor,
      headerShadowVisible: false as const,
      headerBackButtonDisplayMode: "minimal" as const,
      headerShown: true as const,
      // Keep the native header below the status bar / Dynamic Island when the
      // drawer scene has temporarily confused UIKit safe-area measurement.
      statusBarTranslucent: true as const,
      // Hint for any path that still reads RN insets for header padding.
      safeAreaInsets: {
        top: insets.top,
        bottom: insets.bottom,
        left: insets.left,
        right: insets.right,
      },
    }),
    [
      backgroundColor,
      headerTintColor,
      insets.bottom,
      insets.left,
      insets.right,
      insets.top,
    ],
  );
}
