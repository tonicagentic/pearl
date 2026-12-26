import { OTLPHttpProtoTraceExporter } from "@vercel/otel";
import { otelIntegration } from "eve/instrumentation/otel";

import {
  allowAiTraceAttribute,
  consentedAiSpans,
  POSTHOG_DISTINCT_ID,
  POSTHOG_RUNTIME_PRINCIPAL,
} from "@/lib/observability/ai-trace-consent";
import {
  posthogAiTracesEndpoint,
  posthogProjectToken,
} from "@/lib/observability/posthog-config";

const token = posthogProjectToken();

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

/**
 * eve destination exportPolicy hands processors a facade whose attribute bag is
 * rebuilt whenever a span method runs. Snapshot before OTLP serialization so
 * `posthog.distinct_id` survives that refresh.
 */
function snapshotSpan(
  span: ExportSpan,
  distinctId: string,
): ExportSpan {
  const context = span.spanContext();
  const attributes: Record<string, unknown> = {
    ...span.attributes,
    [POSTHOG_DISTINCT_ID]: distinctId,
  };
  delete attributes[POSTHOG_RUNTIME_PRINCIPAL];
  return {
    name: span.name,
    kind: span.kind,
    attributes,
    startTime: span.startTime,
    endTime: span.endTime,
    status: { code: (span.status as { code: number }).code },
    // Keep exception bodies and arbitrary span-event payloads out of PostHog.
    events: [],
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
    void import("@/lib/diagnostics/settings-store").then(({ hasAiTraceConsent, getAiTraceSessionOwner }) =>
      consentedAiSpans(spans, hasAiTraceConsent, getAiTraceSessionOwner),
    ).then((permitted) => {
      if (permitted.length) {
        this.inner.export(permitted.map(({ span, owner }) => snapshotSpan(span, owner)), resultCallback);
      } else {
        resultCallback({ code: 0 });
      }
    }).catch((cause: unknown) =>
      resultCallback({ code: 1, error: cause instanceof Error ? cause : undefined }),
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
    attribute: ({ key, value }) => ({ emit: allowAiTraceAttribute(key, value) }),
  },
  runtimeContext(input) {
    const principal = input.session.auth.current;
    if (!token || principal?.principalType !== "user" || !principal.principalId) {
      return undefined;
    }
    return { [POSTHOG_DISTINCT_ID]: principal.principalId };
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
