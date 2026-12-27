import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AnimatedPearlSymbol } from "@/components/animated-pearl-symbol";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import {
  usePearlCardBackground,
  usePearlForeground,
  usePearlHairlineBorder,
  usePearlMutedForeground,
  usePearlScreenBackground,
} from "@/src/navigation-theme";

export default function VerifyEmailScreen() {
  const { token } = useLocalSearchParams<{ token?: string | string[] }>();
  const router = useRouter();
  const started = useRef(false);
  const { signInError, signInState, verifyEmailToken } = useAuth();
  const value = Array.isArray(token) ? token[0] : token;
  const backgroundColor = usePearlScreenBackground();
  const foregroundColor = usePearlForeground();
  const mutedColor = usePearlMutedForeground();
  const cardColor = usePearlCardBackground();
  const borderColor = usePearlHairlineBorder();

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!value) return;
    // Auth/onboarding protected routes own the success transition. Issuing a
    // second replace here can race the guard swap and loop the routing queue.
    void verifyEmailToken(value);
  }, [value, verifyEmailToken]);

  const retry = () => {
    if (!value) return;
    void verifyEmailToken(value);
  };

  const hasError = !value || signInState === "error";

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor }]}>
      <View style={styles.content}>
        <View
          style={[
            styles.markShell,
            { backgroundColor: cardColor, borderColor },
          ]}
        >
          <AnimatedPearlSymbol
            animate={!hasError}
            color={foregroundColor}
            size={76}
          />
        </View>
        <View style={styles.copy}>
          <Text variant="display" weight="semibold" className="text-center tracking-tight">
            {hasError ? "That link didn’t work" : "Verifying your email"}
          </Text>
          <Text
            variant="body"
            tone="muted"
            className="max-w-sm text-center leading-[23px]"
          >
            {hasError
              ? signInError ??
                "The link may have expired. Request a fresh email and try again."
              : "One moment while Pearl securely prepares your space."}
          </Text>
        </View>
        {!hasError ? (
          <View style={styles.status}>
            <ActivityIndicator color={foregroundColor} />
            <Text variant="secondary" style={{ color: mutedColor }}>
              Finishing setup…
            </Text>
          </View>
        ) : null}
      </View>

      {hasError ? (
        <View style={styles.actions}>
          {value ? (
            <Button
              label="Try again"
              onPress={retry}
            />
          ) : null}
          <Button
            label="Back to sign in"
            variant="ghost"
            onPress={() => router.replace("/sign-in/email", { withAnchor: true })}
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 16,
    justifyContent: "space-between",
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
  },
  markShell: {
    width: 120,
    height: 120,
    borderRadius: 38,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: {
    alignItems: "center",
    gap: 8,
  },
  status: {
    minHeight: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  actions: { gap: 8 },
});
