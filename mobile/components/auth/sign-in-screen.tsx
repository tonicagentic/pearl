import { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  TextInput,
  View,
  type LayoutChangeEvent,
  type TextInputInstance,
} from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { router, Stack, useNavigation } from "expo-router";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { ChevronLeftIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { SignInGateReveal } from "@/components/intro/signed-out-video-intro";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text, TEXT_METRICS } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { useAuth, type AuthCtaFrame } from "@/src/auth";
import { openWebUrlExternally } from "@/src/open-web-url";
import {
  isAppleSignInAvailable,
  isGoogleSignInAvailable,
} from "@/src/social-auth";

const PRIVACY_URL = "https://pearl.diy/privacy";
const TERMS_URL = "https://pearl.diy/terms";

type GatePhase = "gate" | "email";
type AuthFlow = "sign-up" | "sign-in" | "forgot";
type AuthStep = "email" | "password";

/**
 * `full` — local phase swap (signup sheet).
 * `gate` — methods ↔ email in place (video stays for cold start).
 * `email` — stack route `/sign-in/email` for deep links.
 */
export type SignInVariant = "full" | "gate" | "email";

const INPUT_FONT = 28;
const INPUT_LINE = 34;
const LARGE_INPUT_HEIGHT = TEXT_METRICS.display.lineHeight + 16;

/**
 * Signed-out gate: capable-line reveal → video + continue methods, then email.
 * Sign-in vs sign-up is inferred from the email probe — never a user choice.
 */
export function SignInScreen({
  onCtaFrame,
  onBack,
  handOffActive = false,
  skipIntro = false,
  variant = "full",
}: {
  /** Latest measured CTA frame for the composer morph. */
  onCtaFrame?: (frame: AuthCtaFrame) => void;
  /** Dismiss when this screen was opened on top of the app (guest sign-in). */
  onBack?: () => void;
  /** Hide interactive chrome while the morph overlay owns the transition. */
  handOffActive?: boolean;
  /**
   * Guest push / signup sheet: no reveal — methods with a short header.
   * Cold signed-out entry runs the capable-line → video gate reveal.
   */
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
  /** Pushed `/sign-in/email` route — native liquid-glass back + swipe-to-pop. */
  const isStackEmail = variant === "email";

  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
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
  /** Root overlay lift for video-email Continue (px from screen bottom). */
  const [keyboardLift, setKeyboardLift] = useState(0);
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
  /** Cold signed-out entry — keep SignInGateReveal mounted across methods ↔ email. */
  const onVideoGate = variant === "gate" && !skipIntro;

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

  useEffect(() => {
    if (!onVideoGate || !showingEmail) {
      setKeyboardLift(0);
      return;
    }
    const onShow = (event: { endCoordinates: { height: number } }) => {
      setKeyboardLift(Math.max(0, event.endCoordinates.height));
    };
    const onHide = () => setKeyboardLift(0);
    const subs = [
      Keyboard.addListener("keyboardWillShow", onShow),
      Keyboard.addListener("keyboardDidShow", onShow),
      Keyboard.addListener("keyboardWillHide", onHide),
      Keyboard.addListener("keyboardDidHide", onHide),
    ];
    const visible = Keyboard.metrics();
    if (visible && visible.height > 0) {
      setKeyboardLift(visible.height);
    }
    return () => {
      for (const sub of subs) sub.remove();
    };
  }, [onVideoGate, showingEmail]);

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

  const renderProgressSegments = (onVideo: boolean) =>
    Array.from({ length: stepCount }, (_, i) => (
      <View
        key={i}
        className={
          onVideo
            ? i <= stepIndex
              ? "h-[3px] flex-1 rounded-xs bg-white"
              : "h-[3px] flex-1 rounded-xs bg-white/20"
            : i <= stepIndex
              ? "h-[3px] flex-1 rounded-xs bg-foreground"
              : "h-[3px] flex-1 rounded-xs bg-border"
        }
      />
    ));

  const progressSegments = renderProgressSegments(false);
  const videoProgressSegments = renderProgressSegments(true);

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

  const goToEmail = () => {
    clearMessages();
    setFlow("sign-up");
    setStep("email");
    setPassword("");
    setConfirmPassword("");
    // Gate stays mounted (video keeps looping); stack email is deep-link only.
    setPhase("email");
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
        setStep("email");
        setPassword("");
        setConfirmPassword("");
        return;
      }
      leaveEmailToGate();
      return;
    }
    onBack?.();
  };

  const goToPassword = async () => {
    if (!emailOk) {
      setLocalError("Enter a valid email address.");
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
      setStep("password");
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
        return;
      }
      if (password !== confirmPassword) {
        setLocalError("Passwords don’t match.");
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

  const methodStack = (
    <View className="gap-3 px-6 pt-4">
      {googleAvailable ? (
        <Button
          label="Continue with Google"
          variant="secondary"
          loading={busy}
          disabled={busy || handOffActive}
          onPress={() => void signInWithGoogle(ctaFrameRef.current)}
        />
      ) : null}
      {appleAvailable ? (
        <AppleAuthentication.AppleAuthenticationButton
          testID="e2e-apple-sign-in"
          accessibilityLabel="Continue with Apple"
          buttonType={
            AppleAuthentication.AppleAuthenticationButtonType.CONTINUE
          }
          buttonStyle={
            onVideoGate
              ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
              : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
          }
          cornerRadius={12}
          style={{ width: "100%", height: 48 }}
          onPress={() => {
            if (busy || handOffActive) return;
            void signInWithApple(ctaFrameRef.current);
          }}
        />
      ) : null}
      <Button
        label="Continue with Email"
        disabled={busy || handOffActive}
        onPress={goToEmail}
      />
      {error && showingGate && !handOffActive ? (
        <Text
          accessibilityRole="alert"
          variant="secondary"
          tone="destructive"
          className="text-center"
        >
          {error}
        </Text>
      ) : null}
      <View className="mt-2 flex-row items-center justify-center gap-3">
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Privacy policy"
          onPress={() => openWebUrlExternally(PRIVACY_URL)}
        >
          <Text
            variant="caption"
            className={
              onVideoGate
                ? "text-white/55 underline"
                : "opacity-70 underline"
            }
          >
            Privacy
          </Text>
        </Pressable>
        <Text
          variant="caption"
          className={onVideoGate ? "text-white/30" : "opacity-40"}
        >
          ·
        </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Terms of service"
          onPress={() => openWebUrlExternally(TERMS_URL)}
        >
          <Text
            variant="caption"
            className={
              onVideoGate
                ? "text-white/55 underline"
                : "opacity-70 underline"
            }
          >
            Terms
          </Text>
        </Pressable>
      </View>
    </View>
  );

  // Small gap above the keys so Continue isn’t flush with the keyboard.
  const videoEmailBottomPad =
    keyboardLift > 0
      ? keyboardLift + 20
      : Math.max(insets.bottom, 12);

  const videoEmailForm = (
    <View
      className="flex-1 px-6"
      style={{
        opacity: handOffActive ? 0 : 1,
        paddingBottom: videoEmailBottomPad,
      }}
    >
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
            <Icon as={ChevronLeftIcon} size={20} className="text-white" />
            <Text variant="body" weight="medium" className="text-white">
              Back
            </Text>
          </Pressable>
        ) : (
          <View className="min-h-11 min-w-12 justify-center pl-2" />
        )}
        <View className="flex-1 flex-row items-center gap-1.5">
          {videoProgressSegments}
        </View>
        <View className="min-h-11 min-w-12 justify-center pl-2" />
      </View>

      <View className="items-center gap-1.5 pt-3">
        <Text
          variant="title"
          weight="semibold"
          className="text-center text-white"
        >
          {title}
        </Text>
        <Text
          variant="body"
          numberOfLines={1}
          className="text-center text-white/55"
        >
          {subtitle}
        </Text>
        {info && !handOffActive ? (
          <Text
            testID="forgot-password-sent"
            accessibilityLabel={info}
            accessibilityRole="text"
            variant="secondary"
            className="mt-2 text-center text-white"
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
          <TextInput
            ref={emailRef}
            accessibilityLabel="Email address"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            autoFocus
            editable={!busy && !handOffActive}
            keyboardType="email-address"
            onChangeText={(value) => {
              setEmail(value);
              clearMessages();
            }}
            onSubmitEditing={onContinue}
            placeholder="Email address"
            placeholderTextColor={mutedColor ?? undefined}
            returnKeyType="go"
            textAlign="center"
            textContentType="emailAddress"
            value={email}
            className="font-medium text-white"
            style={largeInputStyle}
            keyboardAppearance="dark"
          />
        ) : (
          <View className="gap-5">
            <TextInput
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
              onSubmitEditing={() => {
                if (flow === "sign-up") confirmRef.current?.focus();
                else onContinue();
              }}
              placeholder="Password"
              placeholderTextColor={mutedColor ?? undefined}
              returnKeyType={flow === "sign-up" ? "next" : "go"}
              secureTextEntry
              textAlign="center"
              textContentType={
                flow === "sign-up" ? "newPassword" : "password"
              }
              value={password}
              className="font-medium text-white"
              style={largeInputStyle}
              keyboardAppearance="dark"
            />
            {flow === "sign-up" ? (
              <TextInput
                ref={confirmRef}
                accessibilityLabel="Confirm password"
                autoComplete="new-password"
                editable={!busy && !handOffActive}
                onChangeText={(value) => {
                  setConfirmPassword(value);
                  clearMessages();
                }}
                onSubmitEditing={onContinue}
                placeholder="Confirm password"
                placeholderTextColor={mutedColor ?? undefined}
                returnKeyType="go"
                secureTextEntry
                textAlign="center"
                textContentType="newPassword"
                value={confirmPassword}
                className="font-medium text-white"
                style={largeInputStyle}
                keyboardAppearance="dark"
              />
            ) : null}
          </View>
        )}
      </View>

      <View className="gap-2 pb-0">
        {flow === "sign-in" && step === "password" ? (
          <Pressable
            accessibilityRole="button"
            className="min-h-11 items-center justify-center"
            disabled={busy}
            onPress={() => {
              clearMessages();
              setFlow("forgot");
              setStep("email");
              // Keep the email already entered on the password step.
              setPassword("");
              setConfirmPassword("");
            }}
          >
            <Text variant="body" className="text-center text-white/55">
              Forgot password?
            </Text>
          </Pressable>
        ) : keyboardLift > 0 ? null : (
          <View className="min-h-11" />
        )}
        <View onLayout={onCtaLayout} collapsable={false}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              disabled: !canContinue,
              busy,
            }}
            disabled={!canContinue}
            onPress={onContinue}
            className={
              canContinue
                ? "min-h-[54px] items-center justify-center rounded-full bg-white"
                : "min-h-[54px] items-center justify-center rounded-full bg-white/30"
            }
          >
            <Text
              variant="label"
              weight="semibold"
              className={canContinue ? "text-black" : "text-white/55"}
            >
              {ctaLabel}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );

  if (onVideoGate) {
    return (
      <View
        className="absolute inset-0 bg-black"
        pointerEvents={handOffActive ? "none" : "auto"}
      >
        <View className="flex-1" style={{ opacity: handOffActive ? 0 : 1 }}>
          <SignInGateReveal showMark={showingGate}>
            {showingGate ? methodStack : videoEmailForm}
          </SignInGateReveal>
        </View>
      </View>
    );
  }

  if (showingGate) {
    return (
      <SafeAreaView
        className="absolute inset-0 bg-background"
        pointerEvents={handOffActive ? "none" : "auto"}
      >
        <View
          className="flex-1 pb-3"
          style={{ opacity: handOffActive ? 0 : 1 }}
        >
          {onBack && !handOffActive ? (
            <View className="min-h-11 flex-row items-center px-6 pt-1">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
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
            </View>
          ) : null}

          <View className="flex-1 justify-center gap-1.5 px-6">
            <Text
              variant="title"
              weight="semibold"
              className="text-center tracking-tight"
            >
              Continue to Pearl
            </Text>
            <Text variant="body" tone="muted" className="text-center">
              Use any option — new or returning
            </Text>
          </View>

          {methodStack}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      className="absolute inset-0 bg-background"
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
              {/*
                Native Toolbar.Button — circular liquid glass + press.
                Custom GlassView on a flat black field reads as invisible.
              */}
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
                autoFocus
                editable={!busy && !handOffActive}
                keyboardType="email-address"
                onChangeText={(value) => {
                  setEmail(value);
                  clearMessages();
                }}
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

          <View className="gap-2 pb-3">
            {flow === "sign-in" && step === "password" && !handOffActive ? (
              <Pressable
                accessibilityRole="button"
                className="min-h-11 items-center justify-center"
                disabled={busy}
                onPress={() => {
                  clearMessages();
                  setFlow("forgot");
                  setStep("email");
                  // Keep the email already entered on the password step.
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
