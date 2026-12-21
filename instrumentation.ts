import { createOnRequestError } from "@posthog/next";

import {
  posthogHost,
  posthogProjectToken,
  warnIfPostHogServerUnconfigured,
} from "@/lib/observability/posthog-config";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  warnIfPostHogServerUnconfigured();
  const { getPostHogServer } = await import("@/lib/observability/posthog-server");
  const { setServerErrorCapture } = await import("@/lib/observability/report-error");
  setServerErrorCapture((error, context) => {
    const posthog = getPostHogServer();
    if (!posthog) return;
    posthog.captureException(error, undefined, {
      source: context.source,
      digest: context.digest,
      path: context.path,
      ...(context.extra ?? {}),
    });
  });
  getPostHogServer();
  const { registerPearlTracing } = await import("@/lib/observability/otel");
  registerPearlTracing("pearl-web");
}

const token = posthogProjectToken();

export const onRequestError = createOnRequestError({
  apiKey: token,
  host: posthogHost(),
  disabled: !token,
});
