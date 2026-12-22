import { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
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
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { WelcomeHero } from "@/components/auth/welcome-hero";
import { useBootHandoffStarted } from "@/components/shell/boot-fade-overlay";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { MailIcon } from "@/components/ui/icons";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { useAuth, type AuthCtaFrame } from "@/src/auth";
import {
  passwordValidationMessage,
  validatePassword,
} from "@/lib/auth/password-policy";
import { KeyboardStickyView } from "@/src/keyboard-controller";
import {
  usePearlCardBackground,
  usePearlHairlineBorder,
  usePearlMutedBackground,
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
const AUTH_SCENE_MS = 360;
const AUTH_MARK_SIZE = 184;
const AUTH_MARK_COMPACT_SIZE = 52;
const AUTH_SCENE_EASING = Easing.bezier(0.2, 0.82, 0.2, 1);
const DEMO_EMAIL_CODE_ENABLED =
  __DEV__ || process.env.EXPO_PUBLIC_E2E === "1";

type GatePhase = "gate" | "email";
type AuthFlow = "sign-up" | "sign-in" | "forgot";
type AuthStep = "email" | "password" | "verification";

/**
 * `full` — local phase swap (signup sheet).
 * `gate` — methods ↔ email in place.
 * `email` — stack route `/sign-in/email` for deep links.
 */
export type SignInVariant = "full" | "gate" | "email";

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
    resendVerificationEmail,
    verifyEmailCode,
    clearPendingVerification,
    signInState,
    signInError,
  } = useAuth();
  const googleAvailable = isGoogleSignInAvailable();
  const [appleAvailable, setAppleAvailable] = useState(false);
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const bootHandoffStarted = useBootHandoffStarted();
  const reduceMotion = useReducedMotion();
  const gateReveal = useSharedValue(bootHandoffStarted ? 1 : 0);
  /** Pushed `/sign-in/email` route — native liquid-glass back + swipe-to-pop. */
  const isStackEmail = variant === "email";

  const backgroundColor = usePearlScreenBackground();
  const cardColor = usePearlCardBackground();
  const mutedBackground = usePearlMutedBackground();
  const hairlineColor = usePearlHairlineBorder();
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
  const [sceneTransitioning, setSceneTransitioning] = useState(false);
  const [resendWait, setResendWait] = useState(0);
  const [verificationCode, setVerificationCode] = useState("");
  const sceneProgress = useSharedValue(isStackEmail ? 1 : 0);
  const stepProgress = useSharedValue(1);
  const ctaFrameRef = useRef<AuthCtaFrame | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmRef = useRef<TextInputInstance>(null);

  const busy = signInState === "signing-in" || checkingEmail;
  const error = localError ?? signInError;
  const trimmedEmail = email.trim();
  const emailOk = trimmedEmail.includes("@") && trimmedEmail.includes(".");
  const passwordPolicy = validatePassword(password, confirmPassword);
  // Phase owns gate↔email for `gate` / `full`. Stack `email` is always email.
  const showingGate = !isStackEmail && phase === "gate";
  const showingEmail = isStackEmail || phase === "email";

  const stepCount = flow === "forgot" ? 1 : 2;
  const stepIndex = flow === "forgot" || step === "email" ? 0 : 1;

  const canContinue =
    !busy &&
    !handOffActive &&
    (step === "verification"
      ? DEMO_EMAIL_CODE_ENABLED
        ? /^\d{6}$/.test(verificationCode)
        : resendWait === 0
      : step === "email"
      ? emailOk
      : flow === "sign-in"
        ? password.length > 0
        : confirmPassword.length > 0 && passwordPolicy.valid);

  useEffect(() => {
    if (signInState !== "awaiting-verification") return;
    Keyboard.dismiss();
    setFlow("sign-up");
    setStep("verification");
    setResendWait(30);
    prepareFormStep();
  }, [signInState]);

  useEffect(() => {
    if (resendWait <= 0) return;
    const timer = setTimeout(() => setResendWait((value) => Math.max(0, value - 1)), 1_000);
    return () => clearTimeout(timer);
  }, [resendWait]);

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

  const markStyle = useAnimatedStyle(() => {
    const progress = sceneProgress.get();
    const compactCenterY = insets.top + 52;
    const centeredY = windowHeight / 2;
    return {
      transform: [
        {
          translateY: interpolate(
            progress,
            [0, 1],
            [0, compactCenterY - centeredY],
          ),
        },
        {
          scale: interpolate(
            progress,
            [0, 1],
            [1, AUTH_MARK_COMPACT_SIZE / AUTH_MARK_SIZE],
          ),
        },
      ],
    };
  });

  const gateExitStyle = useAnimatedStyle(() => {
    const progress = sceneProgress.get();
    return {
      opacity: interpolate(progress, [0, 0.3], [1, 0], "clamp"),
      transform: [
        {
          translateY: interpolate(progress, [0, 0.3], [0, 6], "clamp"),
        },
      ],
    };
  });

  const formEntranceStyle = useAnimatedStyle(() => {
    const progress = sceneProgress.get();
    return {
      opacity: interpolate(progress, [0.22, 0.82], [0, 1], "clamp"),
      transform: [
        {
          translateY: interpolate(progress, [0.22, 0.82], [8, 0], "clamp"),
        },
      ],
    };
  });

  const backEntranceStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(
          sceneProgress.get(),
          [0.18, 0.72],
          [8, 0],
          "clamp",
        ),
      },
    ],
  }));

  const ctaEntranceStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      sceneProgress.get(),
      [0.38, 0.88],
      [0, 1],
      "clamp",
    ),
  }));

  const formStepStyle = useAnimatedStyle(() => ({
    opacity: stepProgress.get(),
    transform: [
      {
        translateY: interpolate(stepProgress.get(), [0, 1], [5, 0]),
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
    if (handOffActive || !showingEmail || sceneTransitioning) return;
    const id = requestAnimationFrame(() => {
      if (step === "email" || flow === "forgot") emailRef.current?.focus();
      else passwordRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [step, flow, handOffActive, sceneTransitioning, showingEmail]);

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

  const finishEnterEmail = () => {
    setSceneTransitioning(false);
  };

  const finishLeaveEmail = () => {
    resetEmailFields();
    setPhase("gate");
    setSceneTransitioning(false);
  };

  const enterEmailFromGate = () => {
    clearMessages();
    setStep("email");
    setPhase("email");
    setSceneTransitioning(true);
    sceneProgress.set(
      reduceMotion
        ? 1
        : withTiming(
            1,
            { duration: AUTH_SCENE_MS, easing: AUTH_SCENE_EASING },
            (finished) => {
              if (finished) runOnJS(finishEnterEmail)();
            },
          ),
    );
    if (reduceMotion) finishEnterEmail();
  };

  const leaveEmailToGate = () => {
    if (variant === "email") {
      resetEmailFields();
      if (router.canGoBack()) {
        router.back();
        return;
      }
      router.replace("/sign-in");
      return;
    }
    Keyboard.dismiss();
    setSceneTransitioning(true);
    sceneProgress.set(
      reduceMotion
        ? 0
        : withTiming(
            0,
            { duration: AUTH_SCENE_MS, easing: AUTH_SCENE_EASING },
            (finished) => {
              if (finished) runOnJS(finishLeaveEmail)();
            },
          ),
    );
    if (reduceMotion) finishLeaveEmail();
  };

  const revealFormStep = () => {
    stepProgress.set(
      reduceMotion
        ? 1
        : withTiming(1, {
            duration: 180,
            easing: AUTH_SCENE_EASING,
          }),
    );
  };

  const prepareFormStep = () => {
    stepProgress.set(reduceMotion ? 1 : 0);
    if (!reduceMotion) requestAnimationFrame(revealFormStep);
  };

  const onGateBack = () => {
    if (busy || handOffActive) return;
    if (showingEmail) {
      if (step === "verification") {
        clearPendingVerification();
        clearMessages();
        setVerificationCode("");
        setPassword("");
        setConfirmPassword("");
        setStep("email");
        prepareFormStep();
        return;
      }
      if (flow === "forgot") {
        clearMessages();
        setFlow("sign-in");
        setStep("password");
        setInfo(null);
        prepareFormStep();
        return;
      }
      if (step === "password") {
        clearMessages();
        setPassword("");
        setConfirmPassword("");
        setStep("email");
        prepareFormStep();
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
      prepareFormStep();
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
      const validationError = passwordValidationMessage(password, confirmPassword);
      if (validationError) {
        setLocalError(validationError);
        if (!passwordPolicy.longEnough || !passwordPolicy.shortEnough) {
          passwordRef.current?.focus();
        } else {
          confirmRef.current?.focus();
        }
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
    if (step === "verification") {
      if (DEMO_EMAIL_CODE_ENABLED) {
        void verifyEmailCode(trimmedEmail, verificationCode);
        return;
      }
      if (resendWait > 0) return;
      void resendVerificationEmail(trimmedEmail).then((sent) => {
        if (sent) setResendWait(30);
      });
      return;
    }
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
    step === "verification"
      ? "Check your email"
      : flow === "forgot"
      ? "Reset your password"
      : step === "email"
        ? "Enter your email address"
        : flow === "sign-up"
          ? "Create a password"
          : "Enter your password";

  const subtitle =
    step === "verification"
      ? trimmedEmail
      : flow === "forgot"
      ? "We’ll email you a link to reset it"
      : step === "email"
        ? "We’ll create an account if you’re new"
        : flow === "sign-up"
          ? "Use 8–128 characters"
          : trimmedEmail;

  const ctaLabel =
    step === "verification"
      ? DEMO_EMAIL_CODE_ENABLED
        ? signInState === "signing-in"
          ? "Verifying…"
          : "Confirm email"
        : resendWait > 0
        ? `Resend in ${resendWait}s`
        : "Resend email"
      : checkingEmail
      ? "Checking…"
      : signInState === "signing-in"
        ? flow === "forgot"
          ? "Sending…"
          : "Continuing…"
        : flow === "forgot"
          ? "Send reset link"
          : "Continue";

  const showBack = !handOffActive;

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
              <Animated.View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, markStyle]}
              >
                <WelcomeHero
                  appearance="launch"
                  busy={busy || handOffActive}
                />
              </Animated.View>

              <Animated.View
                pointerEvents={
                  bootHandoffStarted && !handOffActive ? "auto" : "none"
                }
                style={[
                  styles.gateChrome,
                  gateChromeStyle,
                  gateExitStyle,
                ]}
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
                      onPress={enterEmailFromGate}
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
      edges={
        isStackEmail
          ? ["left", "right"]
          : ["left", "right", "bottom"]
      }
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
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, markStyle]}
      >
        <WelcomeHero
          appearance="launch"
          busy={busy || handOffActive}
        />
      </Animated.View>
      <View
        pointerEvents={sceneTransitioning ? "none" : "auto"}
        className="flex-1 px-6"
        style={[
          { opacity: handOffActive ? 0 : 1 },
          isStackEmail
            ? {
                paddingTop:
                  Platform.OS === "ios" ? 16 : 8,
              }
            : { paddingTop: insets.top },
        ]}
      >
        {isStackEmail ? null : (
          <View className="relative min-h-11 flex-row items-center pt-1">
            {showBack ? (
              <Animated.View style={backEntranceStyle}>
                <LiquidGlassShell
                  interactive
                  fallbackColor="rgba(34,34,34,0.92)"
                  style={styles.backGlass}
                  contentStyle={styles.backGlassContent}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Back"
                    disabled={busy}
                    hitSlop={8}
                    onPress={onGateBack}
                    style={({ pressed }) => [
                      styles.backButton,
                      pressed && styles.backButtonPressed,
                      busy && styles.controlDisabled,
                    ]}
                  >
                    <Icon
                      as={ChevronLeftIcon}
                      className="size-[18px]"
                      color="rgba(255,255,255,0.92)"
                    />
                    <Text
                      variant="secondary"
                      weight="medium"
                      style={{ color: "rgba(255,255,255,0.92)" }}
                    >
                      Back
                    </Text>
                  </Pressable>
                </LiquidGlassShell>
              </Animated.View>
            ) : (
              <View className="min-h-11 w-[78px]" />
            )}
            <View
              pointerEvents="none"
              className="absolute left-1/2 w-16 -translate-x-1/2 flex-row items-center gap-1.5"
            >
              {progressSegments}
            </View>
          </View>
        )}

        <Animated.View
          className="flex-1"
          style={formEntranceStyle}
        >
          <View className="items-center gap-1.5 pt-10">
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

          <Animated.View
            className="min-h-0 flex-1 justify-start pt-10"
            style={formStepStyle}
          >
            {step === "verification" ? (
              <View className="items-center gap-5 px-2">
                <View
                  style={[
                    styles.verificationCard,
                    {
                      backgroundColor: cardColor,
                      borderColor: hairlineColor,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.verificationIcon,
                      { backgroundColor: mutedBackground },
                    ]}
                  >
                    <Icon
                      as={MailIcon}
                      size={22}
                      color={foregroundColor}
                    />
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text variant="caption" tone="muted" weight="medium">
                      Verification sent to
                    </Text>
                    <Text
                      variant="label"
                      weight="medium"
                      numberOfLines={1}
                    >
                      {trimmedEmail}
                    </Text>
                  </View>
                </View>
                <Text
                  accessibilityRole="text"
                  variant="body"
                  tone="muted"
                  className="max-w-sm text-center"
                >
                  Open the link in your email. Pearl will bring you straight
                  back and finish setting up your space.
                </Text>
                {DEMO_EMAIL_CODE_ENABLED ? (
                  <View className="w-full pt-1">
                    <TextField
                      accessibilityLabel="Demo confirmation code"
                      autoComplete="one-time-code"
                      editable={!busy && !handOffActive}
                      keyboardType="number-pad"
                      label="Demo confirmation code"
                      maxLength={6}
                      onChangeText={(value) => {
                        setVerificationCode(value.replace(/\D/g, "").slice(0, 6));
                        clearMessages();
                      }}
                      onSubmitEditing={onContinue}
                      placeholder="424242"
                      returnKeyType="done"
                      textContentType="oneTimeCode"
                      value={verificationCode}
                    />
                  </View>
                ) : null}
                <Text variant="secondary" tone="muted" className="text-center">
                  {DEMO_EMAIL_CODE_ENABLED
                    ? "Local demo code: 424242"
                    : "You can safely leave Pearl while you check your inbox."}
                </Text>
              </View>
            ) : step === "email" || flow === "forgot" ? (
              <TextField
                ref={emailRef}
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
                label="Email address"
                placeholder="you@example.com"
                returnKeyType="go"
                textContentType="emailAddress"
                value={email}
              />
            ) : (
              <View className="gap-4">
                <TextField
                  ref={passwordRef}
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
                  label="Password"
                  placeholder="Password"
                  returnKeyType={flow === "sign-up" ? "next" : "go"}
                  secureTextEntry
                  textContentType={
                    flow === "sign-up" ? "newPassword" : "password"
                  }
                  value={password}
                />
                {flow === "sign-up" ? (
                  <>
                    <TextField
                      ref={confirmRef}
                      accessibilityLabel="Confirm password"
                      autoComplete="new-password"
                      editable={!busy && !handOffActive}
                      onChangeText={(value) => {
                        setConfirmPassword(value);
                        clearMessages();
                      }}
                      submitBehavior="submit"
                      onSubmitEditing={onContinue}
                      label="Confirm password"
                      placeholder="Confirm password"
                      returnKeyType="go"
                      secureTextEntry
                      textContentType="newPassword"
                      value={confirmPassword}
                    />
                    <View className="min-h-11 gap-1 px-1">
                      <Text
                        variant="secondary"
                        tone={passwordPolicy.longEnough && passwordPolicy.shortEnough ? "muted" : "destructive"}
                      >
                        {passwordPolicy.longEnough && passwordPolicy.shortEnough ? "✓" : "○"} 8–128 characters
                      </Text>
                      <Text
                        variant="secondary"
                        tone={confirmPassword.length === 0 || passwordPolicy.matches ? "muted" : "destructive"}
                      >
                        {confirmPassword.length > 0 && passwordPolicy.matches ? "✓" : "○"} Passwords match
                      </Text>
                    </View>
                  </>
                ) : null}
              </View>
            )}
          </Animated.View>
        </Animated.View>

        <KeyboardStickyView
          offset={{ opened: insets.bottom + 6 }}
        >
          <Animated.View
            className="w-full max-w-md self-center gap-2"
            style={[
              { paddingBottom: Math.max(insets.bottom, 16) },
              ctaEntranceStyle,
            ]}
          >
            {step === "verification" &&
            DEMO_EMAIL_CODE_ENABLED &&
            !handOffActive ? (
              <Pressable
                accessibilityRole="button"
                className="min-h-11 items-center justify-center"
                disabled={busy || resendWait > 0}
                onPress={() => {
                  void resendVerificationEmail(trimmedEmail).then((sent) => {
                    if (sent) setResendWait(30);
                  });
                }}
              >
                <Text variant="body" tone="muted" className="text-center">
                  {resendWait > 0
                    ? `Resend email in ${resendWait}s`
                    : "Resend verification email"}
                </Text>
              </Pressable>
            ) : flow === "sign-in" && step === "password" && !handOffActive ? (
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
                  prepareFormStep();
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
          </Animated.View>
        </KeyboardStickyView>
      </View>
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
  backGlass: {
    width: 78,
    height: 42,
    borderRadius: 21,
  },
  backGlassContent: {
    flex: 1,
  },
  backButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingRight: 7,
  },
  backButtonPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.97 }],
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
  verificationCard: {
    width: "100%",
    minHeight: 76,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  verificationIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
});
