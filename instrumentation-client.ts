import posthog from "posthog-js";

import {
  POSTHOG_PROXY_PATH,
  POSTHOG_UI_HOST,
  assertPostHogClientConfigured,
  posthogProjectToken,
} from "@/lib/observability/posthog-config";

if (assertPostHogClientConfigured()) {
  const token = posthogProjectToken();
  if (token) {
    posthog.init(token, {
      api_host: POSTHOG_PROXY_PATH,
      ui_host: POSTHOG_UI_HOST,
      defaults: "2026-08-30",
      capture_exceptions: true,
      tracing_headers: ["pearl.diy", "localhost", "127.0.0.1", "pearl.localhost"],
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: ".ph-no-capture, [data-ph-mask]",
      },
      persistence: "localStorage+cookie",
    });
    // Keep the initialized client reachable for captureException from error boundaries.
    (window as Window & { posthog?: typeof posthog }).posthog = posthog;
  }
}
