import { OTLPHttpProtoTraceExporter } from "@vercel/otel";
import { otelIntegration } from "eve/instrumentation/otel";

import {
  posthogAiTracesEndpoint,
  posthogProjectToken,
} from "@/lib/observability/posthog-config";

const token = posthogProjectToken();
const RUNTIME_DISTINCT_ID = "ai.settings.context.posthog.distinct_id";
const DISTINCT_ID = "posthog.distinct_id";

type SpanContext = {
  readonly traceId: string;
  readonly spanId: string;
  readonly traceFlags: number;
};

type ExportSpan = {
  readonly name: string;
  readonly kind: number;
  readonly attributes: Record<string, unknown>;
  readonly startTime: unknown;
  readonly endTime: unknown;
  readonly status: unknown;
  readonly events: unknown;
  readonly links: unknown;
  readonly resource: unknown;
  readonly instrumentationScope: unknown;
  readonly duration?: unknown;
  readonly ended?: unknown;
  readonly droppedAttributesCount?: number;
  readonly droppedEventsCount?: number;
  readonly droppedLinksCount?: number;
  readonly parentSpanContext?: SpanContext;
  spanContext: () => SpanContext;
};

type ExportResult = {
  code: number;
  error?: Error;
};

type TraceExporter = {
  export: (
    spans: ExportSpan[],
    resultCallback: (result: ExportResult) => void,
  ) => void;
  forceFlush?: () => Promise<void>;
  shutdown?: () => Promise<void>;
};

function readDistinctId(span: ExportSpan): string | undefined {
  const runtime = span.attributes[RUNTIME_DISTINCT_ID];
  if (typeof runtime === "string" && runtime.trim()) return runtime.trim();
  const existing = span.attributes[DISTINCT_ID];
  if (typeof existing === "string" && existing.trim()) return existing.trim();
  return undefined;
}

/**
 * eve destination exportPolicy hands processors a facade whose attribute bag is
 * rebuilt whenever a span method runs. Snapshot before OTLP serialization so
 * `posthog.distinct_id` survives that refresh.
 */
function snapshotSpan(
  span: ExportSpan,
  distinctId: string | undefined,
): ExportSpan {
  const attributes = { ...span.attributes };
  if (distinctId) {
    attributes[DISTINCT_ID] = distinctId;
  }
  const context = span.spanContext();
  return {
    name: span.name,
    kind: span.kind,
    attributes,
    startTime: span.startTime,
    endTime: span.endTime,
    status: span.status,
    events: span.events,
    links: span.links,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    duration: span.duration,
    ended: span.ended,
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
    parentSpanContext: span.parentSpanContext,
    spanContext: () => context,
  };
}

class PostHogAiTraceExporter implements TraceExporter {
  constructor(private readonly inner: TraceExporter) {}

  export(
    spans: ExportSpan[],
    resultCallback: (result: ExportResult) => void,
  ): void {
    const distinctIdByTrace = new Map<string, string>();
    for (const span of spans) {
      const distinctId = readDistinctId(span);
      if (!distinctId) continue;
      distinctIdByTrace.set(span.spanContext().traceId, distinctId);
    }

    this.inner.export(
      spans.map((span) =>
        snapshotSpan(span, distinctIdByTrace.get(span.spanContext().traceId)),
      ),
      resultCallback,
    );
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush?.() ?? Promise.resolve();
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown?.() ?? Promise.resolve();
  }
}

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
  runtimeContext(input) {
    const principalId = input.session.auth.current?.principalId?.trim();
    if (!principalId) return undefined;
    return { "posthog.distinct_id": principalId };
  },
  ...(token
    ? {
        traceExporter: new PostHogAiTraceExporter(
          new OTLPHttpProtoTraceExporter({
            url: posthogAiTracesEndpoint(),
            headers: { Authorization: `Bearer ${token}` },
          }) as unknown as TraceExporter,
        ),
      }
    : {}),
});
