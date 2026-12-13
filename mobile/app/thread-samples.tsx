import type { ComponentType } from "react";

/**
 * Dev-only thread samples route. In production bundles Metro dead-code-eliminates
 * the require() branch so sample transcripts are excluded from IPA/OTA payloads.
 */
export default function ThreadSamplesRoute() {
  if (!__DEV__) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Screen = (require("@/components/dev/thread-samples-screen") as {
    default: ComponentType;
  }).default;
  return <Screen />;
}
