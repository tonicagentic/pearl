import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { otel } from "eve/instrumentation/otel";

export default otel({
  resource: {
    "service.name": "pearl-eve",
    "deployment.environment": process.env.VERCEL_ENV ?? "development",
  },
  instrumentations: [new PgInstrumentation()],
  tracePolicy: () => ({
    emit: true,
    recordInputs: false,
    recordOutputs: false,
  }),
});
