export const POSTHOG_DISTINCT_ID = "posthog.distinct_id";
export const POSTHOG_RUNTIME_PRINCIPAL =
  "ai.settings.context.posthog.distinct_id";

const PRIVATE_ATTRIBUTE =
  /(sql|statement|query|token|authorization|cookie|email|ssn|account|password|secret|api[_.-]?key)/i;

const TOKEN_METRICS = new Set([
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "gen_ai.usage.cache_read.input_tokens",
  "gen_ai.usage.cache_creation.input_tokens",
  "gen_ai.usage.reasoning.output_tokens",
  "agent.usage.input_tokens",
  "agent.usage.output_tokens",
  "agent.usage.cache_read_tokens",
  "agent.usage.cache_write_tokens",
]);

export function allowAiTraceAttribute(key: string, value: unknown): boolean {
  if (TOKEN_METRICS.has(key)) {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  }
  return !PRIVATE_ATTRIBUTE.test(key);
}

type TraceSpan = {
  readonly name: string;
  readonly attributes: Record<string, unknown>;
  spanContext(): { readonly traceId: string };
};

function spanPrincipals({ attributes }: TraceSpan): string[] {
  const ids = [
    attributes[POSTHOG_RUNTIME_PRINCIPAL],
    ...(attributes["agent.principal.current.type"] === "user"
      ? [attributes["agent.principal.current.id"]]
      : []),
  ];
  return ids.flatMap((id) =>
    typeof id === "string" && id.trim() ? [id.trim()] : [],
  );
}

/**
 * Consent must come from the app's account store. IDs from client analytics,
 * exporter baggage, or other spans in the batch never grant consent.
 */
async function consentedTraceOwners(
  spans: readonly TraceSpan[],
  hasConsent: (userId: string) => Promise<boolean>,
  getSessionOwner?: (sessionId: string) => Promise<string | undefined>,
): Promise<ReadonlyMap<string, string>> {
  const candidates = new Map<string, { principals: Set<string>; sessions: Set<string> }>();
  for (const span of spans) {
    if (!isAiSpan(span)) continue;
    const principals = spanPrincipals(span);
    const traceId = span.spanContext().traceId;
    const candidate = candidates.get(traceId) ?? {
      principals: new Set<string>(),
      sessions: new Set<string>(),
    };
    for (const principal of principals) candidate.principals.add(principal);
    const sessionId = span.attributes["agent.run.id"];
    if (typeof sessionId === "string" && sessionId) candidate.sessions.add(sessionId);
    candidates.set(traceId, candidate);
  }

  const lookups = new Map<string, Promise<string | undefined>>();
  const checks = new Map<string, Promise<boolean>>();
  const allowed = new Map<string, string>();
  await Promise.all([...candidates].map(async ([traceId, { principals, sessions }]) => {
    // Memory or tool-only batches can arrive before a model span supplies a
    // principal. Resolve only the server-generated run ID, never a client ID.
    if (!principals.size && sessions.size === 1 && getSessionOwner) {
      const [sessionId] = sessions;
      let lookup = lookups.get(sessionId);
      if (!lookup) {
        lookup = Promise.resolve().then(() => getSessionOwner(sessionId)).catch(() => undefined);
        lookups.set(sessionId, lookup);
      }
      const owner = await lookup;
      if (owner) principals.add(owner);
    }
    if (principals.size !== 1) return;
    const [principal] = principals;
    let check = checks.get(principal);
    if (!check) {
      check = Promise.resolve().then(() => hasConsent(principal)).catch(() => false);
      checks.set(principal, check);
    }
    if (await check) allowed.set(traceId, principal);
  }));
  return allowed;
}

function isAiSpan(span: TraceSpan): boolean {
  return typeof span.attributes["gen_ai.operation.name"] === "string" ||
    span.name === "agent.step";
}

export async function consentedAiSpans<T extends TraceSpan>(
  spans: readonly T[],
  hasConsent: (userId: string) => Promise<boolean>,
  getSessionOwner?: (sessionId: string) => Promise<string | undefined>,
): Promise<Array<{ span: T; owner: string }>> {
  const owners = await consentedTraceOwners(spans, hasConsent, getSessionOwner);
  return spans.flatMap((span) => {
    const owner = owners.get(span.spanContext().traceId);
    return owner && isAiSpan(span) ? [{ span, owner }] : [];
  });
}
