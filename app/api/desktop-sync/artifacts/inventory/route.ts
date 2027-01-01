import { advanceArtifactInventory } from "@/lib/desktop-replica/artifact-inventory";
import { desktopScope, privateHeaders } from "@/lib/desktop-replica/http";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";

/** Resume inventory for the authenticated account only; there is no user ID or cursor input. */
export async function POST(request: Request) {
  const scope = await desktopScope(request);
  if (scope instanceof Response) return scope;
  try {
    await enforceRateLimit({ prefix: "desktop-artifact-inventory", key: scope.accountId, limit: 30, windowSeconds: 60 });
    const progress = await advanceArtifactInventory(scope, request.signal);
    return Response.json(progress, { status: progress.ready ? 200 : 202,
      headers: { ...privateHeaders, ...(progress.ready ? {} : { "Retry-After": progress.busy ? "5" : "2" }) } });
  } catch (error) {
    const limited = error instanceof RateLimitError;
    return Response.json({ error: limited ? "Try again later." : "Could not advance file inventory." },
      { status: limited ? 429 : 503, headers: { ...privateHeaders, "Retry-After": limited ? String(error.retryAfter) : "15" } });
  }
}
