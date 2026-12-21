import { OTLPHttpProtoTraceExporter } from "@vercel/otel";
import { otelIntegration } from "eve/instrumentation/otel";

const token =
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim() ||
  process.env.POSTHOG_PROJECT_API_KEY?.trim();
const host = (
  process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() ||
  process.env.POSTHOG_HOST?.trim() ||
  "https://us.i.posthog.com"
).replace(/\/$/, "");

export default otelIntegration({
  exportPolicy: {
    span: () => ({ redact: true, inputs: true, outputs: true }),
    attribute: ({ key }) =>
      /(sql|statement|query|token|authorization|cookie|email|ssn|account|password|secret)/i.test(
        key,
      )
        ? { emit: false }
        : { emit: true },
  },
  ...(token
    ? {
        traceExporter: new OTLPHttpProtoTraceExporter({
          url: `${host}/i/v1/traces`,
          headers: { Authorization: `Bearer ${token}` },
        }),
      }
    : {}),
});
