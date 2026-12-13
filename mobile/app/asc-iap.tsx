import type { ComponentType } from "react";

/**
 * Dev-only ASC IAP screenshot route. Dead-code-eliminated in production bundles.
 */
export default function AscIapPreviewRoute() {
  if (!__DEV__) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Screen = (require("@/components/dev/asc-iap-screen") as {
    default: ComponentType;
  }).default;
  return <Screen />;
}
