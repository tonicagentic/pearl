import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type TextInputInstance,
} from "react-native";
import { router, Stack, useNavigation } from "expo-router";
import { SymbolView } from "expo-symbols";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { WelcomeHero } from "@/components/auth/welcome-hero";
import { useBootHandoffStarted } from "@/components/shell/boot-fade-overlay";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text, TEXT_METRICS } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { useAuth, type AuthCtaFrame } from "@/src/auth";
import {
  usePearlScreenBackground,
} from "@/src/navigation-theme";
import { openWebUrlExternally } from "@/src/open-web-url";
import {
  isAppleSignInAvailable,
  isGoogleSignInAvailable,
} from "@/src/social-auth";

const PRIVACY_URL = "https://pearl.diy/privacy";
const TERMS_URL = "https://pearl.diy/terms";
const GATE_BACKGROUND = "#000000";
const GATE_FOREGROUND = "#FFFFFF";
const GATE_CONTROL_BACKGROUND = "#212020";

type GatePhase = "gate" | "email";
type AuthFlow = "sign-up" | "sign-in" | "forgot";
type AuthStep = "email" | "password";

/**
 * `full` — local phase swap (signup sheet).
 * `gate` — methods ↔ email in place.
 * `email` — stack route `/sign-in/email` for deep links.
 */
export type SignInVariant = "full" | "gate" | "email";

const INPUT_FONT = 28;
const INPUT_LINE = 34;
const LARGE_INPUT_HEIGHT = TEXT_METRICS.display.lineHeight + 16;

/**
 * Signed-out gate: clean themed branding + continue methods, then email.
 * Sign-in vs sign-up is inferred from the email probe — never a user choice.
 */
export function SignInScreen({
  onCtaFrame,
  onBack,
  handOffActive = false,
  variant = "full",
}: {
  /** Latest measured CTA frame for the composer morph. */
  onCtaFrame?: (frame: AuthCtaFrame) => void;
  /** Dismiss when this screen was opened on top of the app (guest sign-in). */
  onBack?: () => void;
  /** Hide interactive chrome while the morph overlay owns the transition. */
  handOffActive?: boolean;
  /** Kept for caller compatibility; intro video has been removed. */
  skipIntro?: boolean;
  /** How gate ↔ email are connected — see `SignInVariant`. */
  variant?: SignInVariant;
}) {
  const {
    signIn,
    signUp,
    signInWithGoogle,
    signInWithApple,
    requestPasswordReset,
    checkEmailExists,
    signInState,
    signInError,
  } = useAuth();
  const googleAvailable = isGoogleSignInAvailable();
  const [appleAvailable, setAppleAvailable] = useState(false);
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const bootHandoffStarted = useBootHandoffStarted();
  const reduceMotion = useReducedMotion();
  const gateReveal = useSharedValue(bootHandoffStarted ? 1 : 0);
  /** Pushed `/sign-in/email` route — native liquid-glass back + swipe-to-pop. */
  const isStackEmail = variant === "email";

  const backgroundColor = usePearlScreenBackground();
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  const [phase, setPhase] = useState<GatePhase>(
    variant === "email" ? "email" : "gate",
  );
  const [flow, setFlow] = useState<AuthFlow>("sign-up");
  const [step, setStep] = useState<AuthStep>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const ctaFrameRef = useRef<AuthCtaFrame | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmRef = useRef<TextInputInstance>(null);

  const busy = signInState === "signing-in" || checkingEmail;
  const error = localError ?? signInError;
  const trimmedEmail = email.trim();
  const emailOk = trimmedEmail.includes("@") && trimmedEmail.includes(".");
  // Phase owns gate↔email for `gate` / `full`. Stack `email` is always email.
  const showingGate = !isStackEmail && phase === "gate";
  const showingEmail = isStackEmail || phase === "email";

  const stepCount = flow === "forgot" ? 1 : 2;
  const stepIndex = flow === "forgot" || step === "email" ? 0 : 1;

  const canContinue =
    !busy &&
    !handOffActive &&
    (step === "email"
      ? emailOk
      : flow === "sign-in"
        ? password.length > 0
        : password.length >= 8 &&
          confirmPassword.length > 0 &&
          password === confirmPassword);

  useEffect(() => {
    gateReveal.set(
      reduceMotion
        ? bootHandoffStarted
          ? 1
          : 0
        : withTiming(bootHandoffStarted ? 1 : 0, {
            duration: 420,
            easing: Easing.out(Easing.cubic),
          }),
    );
  }, [bootHandoffStarted, gateReveal, reduceMotion]);

  const gateChromeStyle = useAnimatedStyle(() => ({
    opacity: gateReveal.value,
    transform: [
      {
        translateY: interpolate(gateReveal.value, [0, 1], [12, 0]),
      },
    ],
  }));

  useEffect(() => {
    let cancelled = false;
    void isAppleSignInAvailable().then((ok) => {
      if (!cancelled) setAppleAvailable(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (handOffActive || !showingEmail) return;
    const id = requestAnimationFrame(() => {
      if (step === "email" || flow === "forgot") emailRef.current?.focus();
      else passwordRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [step, flow, handOffActive, showingEmail]);

  // Swipe-back / toolbar back: step password → email first, then pop.
  useEffect(() => {
    if (!isStackEmail) return;

    navigation.setOptions({
      gestureEnabled: !busy && !handOffActive,
    });

    const unsub = navigation.addListener(
      "beforeRemove" as never,
      ((event: { preventDefault: () => void }) => {
        if (busy || handOffActive) {
          event.preventDefault();
          return;
        }
        if (flow === "forgot") {
          event.preventDefault();
          setLocalError(null);
          setInfo(null);
          setFlow("sign-in");
          setStep("password");
          return;
        }
        if (step === "password") {
          event.preventDefault();
          setLocalError(null);
          setInfo(null);
          setStep("email");
          setPassword("");
          setConfirmPassword("");
        }
      }) as never,
    );

    return unsub;
  }, [busy, flow, handOffActive, isStackEmail, navigation, step]);

  const progressSegments = Array.from({ length: stepCount }, (_, i) => (
    <View
      key={i}
      className={
        i <= stepIndex
          ? "h-[3px] flex-1 rounded-xs bg-foreground"
          : "h-[3px] flex-1 rounded-xs bg-border"
      }
    />
  ));

  const onCtaLayout = (event: LayoutChangeEvent) => {
    const target = event.target;
    if (!target || typeof target === "number") return;
    target.measureInWindow(
      (x: number, y: number, width: number, height: number) => {
        if (width <= 0 || height <= 0) return;
        const frame = { x, y, width, height };
        ctaFrameRef.current = frame;
        onCtaFrame?.(frame);
      },
    );
  };

  const clearMessages = () => {
    setLocalError(null);
    setInfo(null);
  };

  const resetEmailFields = () => {
    clearMessages();
    setFlow("sign-up");
    setStep("email");
    setPassword("");
    setConfirmPassword("");
  };

  const leaveEmailToGate = () => {
    resetEmailFields();
    if (variant === "email") {
      if (router.canGoBack()) {
        router.back();
        return;
      }
      router.replace("/sign-in");
      return;
    }
    setPhase("gate");
  };

  const onGateBack = () => {
    if (busy || handOffActive) return;
    if (showingEmail) {
      if (flow === "forgot") {
        clearMessages();
        setFlow("sign-in");
        setStep("password");
        setInfo(null);
        return;
      }
      if (step === "password") {
        clearMessages();
        setPassword("");
        setConfirmPassword("");
        if (!isStackEmail) {
          setPhase("gate");
          setStep("email");
          return;
        }
        setStep("email");
        return;
      }
      leaveEmailToGate();
      return;
    }
    onBack?.();
  };

  const goToPassword = async () => {
    if (busy || handOffActive) return;
    if (!emailOk) {
      setLocalError("Enter a valid email address.");
      emailRef.current?.focus();
      return;
    }
    clearMessages();
    setCheckingEmail(true);
    try {
      const exists = await checkEmailExists(trimmedEmail);
      if (exists === true) {
        setFlow("sign-in");
        setConfirmPassword("");
      } else if (exists === false && flow !== "forgot") {
        setFlow("sign-up");
      }
      setPhase("email");
      setStep("password");
    } catch {
      setLocalError("Couldn’t check your email. Try again.");
    } finally {
      setCheckingEmail(false);
    }
  };

  const submitAuth = () => {
    clearMessages();
    const frame = ctaFrameRef.current;
    if (flow === "sign-up") {
      if (password.length < 8) {
        setLocalError("Use at least 8 characters for your password.");
        passwordRef.current?.focus();
        return;
      }
      if (password !== confirmPassword) {
        setLocalError("Passwords don’t match.");
        confirmRef.current?.focus();
        return;
      }
      void signUp(trimmedEmail, password, frame);
      return;
    }
    if (password.length === 0) {
      setLocalError("Enter your password.");
      return;
    }
    void signIn(trimmedEmail, password, frame);
  };

  const FORGOT_SUCCESS =
    "If an account exists for that email, we sent a reset link. Check your inbox.";

  const submitForgot = () => {
    clearMessages();
    if (!emailOk) {
      setLocalError("Enter a valid email address.");
      return;
    }
    void requestPasswordReset(trimmedEmail).then((ok) => {
      if (ok) {
        setLocalError(null);
        setInfo(FORGOT_SUCCESS);
        return;
      }
      // requestPasswordReset sets signInError; clear success copy so error shows.
      setInfo(null);
    });
  };

  const onContinue = () => {
    if (busy || handOffActive) return;
    if (flow === "forgot") {
      submitForgot();
      return;
    }
    if (step === "email") {
      void goToPassword();
      return;
    }
    submitAuth();
  };

  const title =
    flow === "forgot"
      ? "Reset your password"
      : step === "email"
        ? "Enter your email address"
        : flow === "sign-up"
          ? "Create a password"
          : "Enter your password";

  const subtitle =
    flow === "forgot"
      ? "We’ll email you a link to reset it"
      : step === "email"
        ? "We’ll create an account if you’re new"
        : flow === "sign-up"
          ? "At least 8 characters"
          : trimmedEmail;

  const ctaLabel =
    checkingEmail
      ? "Checking…"
      : signInState === "signing-in"
        ? flow === "forgot"
          ? "Sending…"
          : "Continuing…"
        : flow === "forgot"
          ? "Send reset link"
          : "Continue";

  const showBack = !handOffActive;

  const largeInputStyle = {
    fontSize: INPUT_FONT,
    lineHeight: INPUT_LINE,
    minHeight: LARGE_INPUT_HEIGHT,
    height: LARGE_INPUT_HEIGHT,
    paddingVertical: 8,
    ...(Platform.OS === "android" ? { includeFontPadding: false } : null),
  } as const;

  if (showingGate) {
    return (
      <View
        style={{ flex: 1, backgroundColor: GATE_BACKGROUND }}
        pointerEvents={handOffActive ? "none" : "auto"}
      >
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView
            className="flex-1"
            bounces={false}
            keyboardShouldPersistTaps="handled"
            scrollEnabled={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              opacity: handOffActive ? 0 : 1,
              backgroundColor: GATE_BACKGROUND,
            }}
          >
            <View style={styles.gateRoot}>
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <WelcomeHero
                  appearance="launch"
                  busy={busy || handOffActive}
                />
              </View>

              <Animated.View
                pointerEvents={
                  bootHandoffStarted && !handOffActive ? "auto" : "none"
                }
                style={[styles.gateChrome, gateChromeStyle]}
              >
                {onBack && !handOffActive ? (
                  <View
                    className="min-h-11 flex-row items-center px-6"
                    style={{ paddingTop: insets.top + 4 }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Back"
                      hitSlop={12}
                      onPress={onGateBack}
                      className="-ml-1.5 min-h-11 flex-row items-center justify-center gap-0.5"
                    >
                      <Icon
                        as={ChevronLeftIcon}
                        className="size-5 text-white"
                      />
                      <Text
                        variant="body"
                        weight="medium"
                        style={{ color: GATE_FOREGROUND }}
                      >
                        Back
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={{ height: insets.top + 16 }} />
                )}

                <View className="flex-1" />

                <View
                  className="w-full max-w-md self-center gap-3 px-6 pt-2"
                  style={{ paddingBottom: Math.max(insets.bottom, 20) }}
                >
                  <View onLayout={onCtaLayout}>
                    <Button
                      label="Continue with Email"
                      variant="quiet"
                      style={{ backgroundColor: GATE_CONTROL_BACKGROUND }}
                      textColor={GATE_FOREGROUND}
                      disabled={busy || handOffActive}
                      onPress={() => {
                        clearMessages();
                        setPhase("email");
                        setStep("email");
                      }}
                    />
                  </View>
                  {appleAvailable || googleAvailable ? (
                    <View className="flex-row gap-3">
                      {appleAvailable ? (
                        <Pressable
                          testID="e2e-apple-sign-in"
                          accessibilityRole="button"
                          accessibilityLabel="Continue with Apple"
                          disabled={busy || handOffActive}
                          onPress={() => {
                            if (busy || handOffActive) return;
                            void signInWithApple(ctaFrameRef.current);
                          }}
                          style={({ pressed }) => [
                            styles.socialButton,
                            pressed && styles.socialButtonPressed,
                            (busy || handOffActive) && styles.controlDisabled,
                          ]}
                        >
                          <SymbolView
                            name="apple.logo"
                            size={21}
                            tintColor={GATE_FOREGROUND}
                            weight="medium"
                          />
                        </Pressable>
                      ) : null}
                      {googleAvailable ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Continue with Google"
                          disabled={busy || handOffActive}
                          onPress={() =>
                            void signInWithGoogle(ctaFrameRef.current)
                          }
                          style={({ pressed }) => [
                            styles.socialButton,
                            pressed && styles.socialButtonPressed,
                            (busy || handOffActive) && styles.controlDisabled,
                          ]}
                        >
                          <Text
                            variant="title"
                            weight="semibold"
                            style={{ color: GATE_FOREGROUND }}
                          >
                            G
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                  {error && !handOffActive ? (
                    <Text
                      accessibilityRole="alert"
                      variant="secondary"
                      tone="destructive"
                      className="pt-1 text-center"
                    >
                      {error}
                    </Text>
                  ) : null}
                  <Text
                    adjustsFontSizeToFit
                    variant="caption"
                    className="mt-2 text-center"
                    minimumFontScale={0.85}
                    numberOfLines={1}
                    style={{ color: "rgba(255,255,255,0.55)" }}
                  >
                    By continuing, you agree to our{" "}
                    <Text
                      accessibilityRole="link"
                      accessibilityLabel="Terms of service"
                      variant="caption"
                      weight="medium"
                      style={{ color: GATE_FOREGROUND }}
                      onPress={() => openWebUrlExternally(TERMS_URL)}
                    >
                      Terms
                    </Text>{" "}
                    and{" "}
                    <Text
                      accessibilityRole="link"
                      accessibilityLabel="Privacy policy"
                      variant="caption"
                      weight="medium"
                      style={{ color: GATE_FOREGROUND }}
                      onPress={() => openWebUrlExternally(PRIVACY_URL)}
                    >
                      Privacy Policy
                    </Text>
                    .
                  </Text>
                </View>
              </Animated.View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    );
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor }}
      // Stack email: top inset comes from the transparent header.
      // Leave bottom to KeyboardAvoidingView so Continue stays above the keyboard.
      edges={isStackEmail ? ["left", "right"] : ["top", "left", "right"]}
      pointerEvents={handOffActive ? "none" : "auto"}
    >
      {isStackEmail ? (
        <>
          <Stack.Screen
            options={{
              headerShown: true,
              title: "",
              headerShadowVisible: false,
              headerTintColor: foregroundColor,
              // iOS: omit headerStyle / headerTransparent for system glass.
              ...(Platform.OS === "ios"
                ? {}
                : { headerStyle: { backgroundColor } }),
              // iOS: Stack.Toolbar.Button owns the liquid-glass chevron.
              headerBackVisible: Platform.OS !== "ios",
              headerBackButtonDisplayMode: "minimal",
              headerTitle: () => (
                <View className="w-[120px] flex-row items-center gap-1.5">
                  {progressSegments}
                </View>
              ),
            }}
          />
          {Platform.OS === "ios" ? (
            <Stack.Toolbar placement="left">
              <Stack.Toolbar.Button
                icon="chevron.left"
                accessibilityLabel="Back"
                hidden={busy || handOffActive}
                onPress={onGateBack}
              />
            </Stack.Toolbar>
          ) : null}
        </>
      ) : null}
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <View
          className="flex-1 px-6"
          style={[
            { opacity: handOffActive ? 0 : 1 },
            isStackEmail
              ? {
                  paddingTop:
                    Platform.OS === "ios" ? insets.top + 52 : 8,
                }
              : null,
          ]}
        >
          {isStackEmail ? null : (
            <View className="min-h-11 flex-row items-center gap-4 pt-1">
              {showBack ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back"
                  disabled={busy}
                  hitSlop={12}
                  onPress={onGateBack}
                  className="-ml-1.5 min-h-11 flex-row items-center justify-center gap-0.5"
                >
                  <Icon
                    as={ChevronLeftIcon}
                    className="size-5 text-foreground"
                  />
                  <Text variant="body" weight="medium">
                    Back
                  </Text>
                </Pressable>
              ) : (
                <View className="min-h-11 min-w-12 justify-center pl-2" />
              )}
              <View className="flex-1 flex-row items-center gap-1.5">
                {progressSegments}
              </View>
              <View className="min-h-11 min-w-12 justify-center pl-2" />
            </View>
          )}

          <View className="items-center gap-1.5 pt-3">
            <Text
              variant="title"
              weight="semibold"
              className="text-center tracking-tight"
            >
              {title}
            </Text>
            <Text
              variant="body"
              tone="muted"
              className="text-center"
              numberOfLines={1}
            >
              {subtitle}
            </Text>
            {info && !handOffActive ? (
              <Text
                testID="forgot-password-sent"
                accessibilityLabel={info}
                accessibilityRole="text"
                variant="secondary"
                className="mt-2 text-center"
              >
                {info}
              </Text>
            ) : null}
            {error && !handOffActive ? (
              <Text
                accessibilityRole="alert"
                variant="secondary"
                tone="destructive"
                className="mt-2 text-center"
              >
                {error}
              </Text>
            ) : null}
          </View>

          <View className="min-h-0 flex-1 justify-center gap-4">
            {step === "email" || flow === "forgot" ? (
              <TextField
                ref={emailRef}
                variant="plain"
                accessibilityLabel="Email address"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                editable={!busy && !handOffActive}
                keyboardType="email-address"
                onChangeText={(value) => {
                  setEmail(value);
                  clearMessages();
                }}
                submitBehavior="submit"
                onSubmitEditing={onContinue}
                placeholder="Email address"
                returnKeyType="go"
                textAlign="center"
                textContentType="emailAddress"
                value={email}
                className="font-medium"
                style={largeInputStyle}
              />
            ) : (
              <View className="gap-5">
                <TextField
                  ref={passwordRef}
                  variant="plain"
                  accessibilityLabel="Password"
                  autoComplete={
                    flow === "sign-up" ? "new-password" : "password"
                  }
                  editable={!busy && !handOffActive}
                  onChangeText={(value) => {
                    setPassword(value);
                    clearMessages();
                  }}
                  submitBehavior="submit"
                  onSubmitEditing={() => {
                    if (flow === "sign-up") confirmRef.current?.focus();
                    else onContinue();
                  }}
                  placeholder="Password"
                  returnKeyType={flow === "sign-up" ? "next" : "go"}
                  secureTextEntry
                  textAlign="center"
                  textContentType={
                    flow === "sign-up" ? "newPassword" : "password"
                  }
                  value={password}
                  className="font-medium"
                  style={largeInputStyle}
                />
                {flow === "sign-up" ? (
                  <TextField
                    ref={confirmRef}
                    variant="plain"
                    accessibilityLabel="Confirm password"
                    autoComplete="new-password"
                    editable={!busy && !handOffActive}
                    onChangeText={(value) => {
                      setConfirmPassword(value);
                      clearMessages();
                    }}
                    submitBehavior="submit"
                    onSubmitEditing={onContinue}
                    placeholder="Confirm password"
                    returnKeyType="go"
                    secureTextEntry
                    textAlign="center"
                    textContentType="newPassword"
                    value={confirmPassword}
                    className="font-medium"
                    style={largeInputStyle}
                  />
                ) : null}
              </View>
            )}
          </View>

          <View
            className="w-full max-w-md self-center gap-2"
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          >
            {flow === "sign-in" && step === "password" && !handOffActive ? (
              <Pressable
                accessibilityRole="button"
                className="min-h-11 items-center justify-center"
                disabled={busy}
                onPress={() => {
                  clearMessages();
                  setFlow("forgot");
                  setStep("email");
                  setPassword("");
                  setConfirmPassword("");
                }}
              >
                <Text variant="body" tone="muted" className="text-center">
                  Forgot password?
                </Text>
              </Pressable>
            ) : (
              <View className="min-h-11" />
            )}

            <View onLayout={onCtaLayout} collapsable={false}>
              <Button
                label={ctaLabel}
                loading={busy}
                loadingLabel={ctaLabel}
                disabled={!canContinue}
                onPress={onContinue}
              />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  gateRoot: {
    flex: 1,
    minHeight: "100%",
  },
  gateChrome: {
    flex: 1,
  },
  socialButton: {
    flex: 1,
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 27,
    backgroundColor: GATE_CONTROL_BACKGROUND,
  },
  socialButtonPressed: {
    opacity: 0.82,
  },
  controlDisabled: {
    opacity: 0.5,
  },
});
