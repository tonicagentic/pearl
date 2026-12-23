import PostHog from "posthog-react-native";

const token = process.env.EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const host =
  process.env.EXPO_PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com";

if (!token && __DEV__ && process.env.NODE_ENV !== "test") {
  throw new Error(
    "EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
  );
}

export const posthog = token
  ? new PostHog(token, {
      host,
      enableSessionReplay: true,
      sessionReplayConfig: {
        maskAllTextInputs: true,
        maskAllImages: true,
        maskAllSandboxedViews: true,
        captureNetworkTelemetry: false,
      },
      errorTracking: {
        autocapture: {
          uncaughtExceptions: true,
          unhandledRejections: true,
          console: [],
          nativeCrashes: true,
        },
      },
    })
  : null;

export function identifyPostHogUser(userId: string): void {
  posthog?.identify(userId);
}

export function resetPostHogUser(): void {
  posthog?.reset();
}

export function captureMobileEvent(
  event: string,
  properties?: Record<string, string | number | boolean | null>,
): void {
  posthog?.capture(event, properties);
}

export function captureMobileException(error: unknown): void {
  posthog?.captureException(error);
}

export async function pauseMobileReplay(): Promise<void> {
  try {
    await posthog?.stopSessionRecording();
  } catch {
    // Replay pause must never block Plaid Link or live voice.
  }
}

export async function resumeMobileReplay(): Promise<void> {
  try {
    await posthog?.startSessionRecording();
  } catch {
    // Replay resume must never block the rest of the session.
  }
}
