import { agentRuns } from "eve/instrumentation/otel";

// Account consent is specific to PostHog AI Observability.
export default agentRuns({
  exportPolicy: { span: () => ({ redact: true, inputs: true, outputs: true }) },
});
