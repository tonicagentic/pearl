import type { ComponentType } from "react";

/**
 * Dev-only stream playback route. Dead-code-eliminated in production bundles.
 */
export default function StreamPlaygroundRoute() {
  if (!__DEV__) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Screen = (require("@/components/dev/stream-playground-screen") as {
    default: ComponentType;
  }).default;
  return <Screen />;
}
