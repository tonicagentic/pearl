import { SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchSpanProcessor,
  type ReadableSpan,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { registerInstrumentations } from "@opentelemetry/instrumentation";

import {
  posthogProjectToken,
  posthogTracesEndpoint,
} from "@/lib/observability/posthog-config";

const SENSITIVE_ATTR =
  /(sql|statement|query|token|authorization|cookie|email|ssn|account|password|secret|finance)/i;

class ScrubbingSpanProcessor implements SpanProcessor {
  private readonly inner: SpanProcessor;

  constructor(inner: SpanProcessor) {
    this.inner = inner;
  }

  onStart(
    span: Parameters<SpanProcessor["onStart"]>[0],
    parentContext: Parameters<SpanProcessor["onStart"]>[1],
  ): void {
    this.inner.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
    const attributes = span.attributes as Record<string, unknown>;
    for (const key of Object.keys(attributes)) {
      if (SENSITIVE_ATTR.test(key)) {
        attributes[key] = "[redacted]";
      }
      const value = attributes[key];
      if (typeof value === "string" && /@/.test(value) && value.includes(".")) {
        attributes[key] = "[redacted]";
      }
    }
    this.inner.onEnd(span);
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush();
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }
}

let provider: NodeTracerProvider | null = null;

export function getPearlTracerProvider(): NodeTracerProvider | null {
  return provider;
}

export function registerPearlTracing(serviceName: "pearl-web" | "pearl-eve"): void {
  if (provider) return;
  const token = posthogProjectToken();
  if (!token) return;

  const exporter = new OTLPTraceExporter({
    url: posthogTracesEndpoint(),
    headers: { Authorization: `Bearer ${token}` },
  });

  provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      "service.name": serviceName,
    }),
    spanProcessors: [
      new ScrubbingSpanProcessor(new BatchSpanProcessor(exporter)),
    ],
  });
  provider.register();
  registerInstrumentations({
    instrumentations: [new HttpInstrumentation(), new PgInstrumentation()],
  });
}

export async function flushPearlTracing(): Promise<void> {
  if (!provider) return;
  try {
    await provider.forceFlush();
  } catch {
    // Tracing must never stall the request.
  }
}

export async function withPearlSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  run: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer("pearl");
  return tracer.startActiveSpan(name, async (span) => {
    for (const [key, value] of Object.entries(attributes)) {
      if (!SENSITIVE_ATTR.test(key)) span.setAttribute(key, value);
    }
    try {
      const result = await run(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      span.recordException(error instanceof Error ? error : new Error("span failed"));
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

export function attachPostHogSpanIdentity(headers: Headers): void {
  const span = trace.getActiveSpan();
  if (!span) return;
  const distinctId = headers.get("x-posthog-distinct-id")?.trim();
  const sessionId = headers.get("x-posthog-session-id")?.trim();
  if (distinctId) span.setAttribute("posthogDistinctId", distinctId);
  if (sessionId) span.setAttribute("sessionId", sessionId);
}
