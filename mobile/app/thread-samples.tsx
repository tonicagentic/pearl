import type { ComponentType } from "react";
import { Redirect } from "expo-router";

/**
 * Dev-only thread samples route. In production bundles Metro dead-code-eliminates
 * the require() branch so sample transcripts are excluded from IPA/OTA payloads.
 */
export default function ThreadSamplesRoute() {
  if (!__DEV__ || process.env.EXPO_PUBLIC_ENABLE_THREAD_SAMPLES !== "1") {
    return <Redirect href="/(drawer)" />;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Screen = (require("@/components/dev/thread-samples-screen") as {
    default: ComponentType;
  }).default;
  return <Screen />;
}
