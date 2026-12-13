import type { ComponentType } from "react";

/**
 * Dev-only inline json-render smoke route. Dead-code-eliminated in production bundles.
 */
export default function JsonRenderSmokeRoute() {
  if (!__DEV__) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Screen = (require("@/components/dev/json-render-smoke-screen") as {
    default: ComponentType;
  }).default;
  return <Screen />;
}
