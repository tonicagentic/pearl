import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { otel } from "eve/instrumentation/otel";
import { posthogProjectToken } from "@/lib/observability/posthog-config";

const posthogEnabled = Boolean(posthogProjectToken());

export default otel({
  resource: {
    "service.name": "pearl-eve",
    "deployment.environment": process.env.VERCEL_ENV ?? "development",
  },
  instrumentations: [new PgInstrumentation()],
  tracePolicy: ({ principalType, audience }) => {
    // eve's synchronous policy is a content ceiling, not an account decision.
    // The AI exporter checks consent against the account store before sending.
    // Other destinations redact content regardless of this ceiling.
    const capture = posthogEnabled && principalType === "user" && audience === "private";
    return { emit: true, recordInputs: capture, recordOutputs: capture };
  },
});
