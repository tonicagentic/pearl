import type { ComponentType } from "react";

/**
 * Dev-only RN Thread Inspector route. Dead-code-eliminated in production bundles.
 */
export default function ThreadInspectorRoute() {
  if (!__DEV__) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Screen = (require("@/components/dev/thread-inspector-screen") as {
    default: ComponentType;
  }).default;
  return <Screen />;
}
