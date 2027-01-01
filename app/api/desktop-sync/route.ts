import { desktopPage, ResetDesktopCursor } from "@/lib/desktop-replica/checkpoints";
import { desktopFeed } from "@/lib/desktop-replica/feed";
import { desktopError, desktopScope, privateHeaders } from "@/lib/desktop-replica/http";
import { applyDesktopMemory, desktopOperations } from "@/lib/desktop-replica/memory";
import { readDesktopContent } from "@/lib/desktop-replica/source";
import { sampleQueries } from "@/lib/observability/query-sample";
import { reportAppError } from "@/lib/observability/report-error";
import { enforceRateLimit, RateLimitError } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const rate = Number(process.env.PEARL_DESKTOP_SYNC_SAMPLE_RATE ?? "0.01");
  if (!(Math.random() < rate)) return pull(request);
  const started = performance.now();
  const { result, sample } = await sampleQueries(() => pull(request));
  const build = request.headers.get("x-pearl-desktop-build") ?? "";
  const version = new URL(request.url).searchParams.get("version");
  console.info("desktop-sync.pull", {
    protocol: version === "2" ? 2 : 1,
    build: /^(dev|production)\/\d{1,12}$/.test(build) ? build : undefined,
    status: result.status,
    durationMs: Math.round(performance.now() - started),
    responseBytes: Number(result.headers.get("content-length")) || undefined,
    ...sample,
  });
  return result;
}

function syncPage(page: unknown) {
  const body = JSON.stringify(page);
  return new Response(body, {
    headers: { ...privateHeaders, "content-type": "application/json",
      "content-length": String(Buffer.byteLength(body)) },
  });
}

async function pull(request: Request) {
  const scope = await desktopScope(request);
  if (scope instanceof Response) return scope;
  const search = new URL(request.url).searchParams;
  const cursor = search.get("cursor");
  const version = search.get("version");
  if (version && version !== "2") return desktopError("Unsupported desktop sync protocol.", 400);
  const production = (process.env.VERCEL_ENV ?? process.env.NODE_ENV) === "production";
  const enabled = version === "2"
    ? process.env.PEARL_DESKTOP_SYNC_V2 !== "0" && (!production || process.env.PEARL_DESKTOP_SYNC_V2 === "1")
    : !production || process.env.PEARL_DESKTOP_SYNC_LEGACY === "1";
  if (!enabled) {
    return Response.json({ error: "Desktop offline sync is paused on this server.", code: "desktop_sync_paused" },
      { status: 503, headers: { ...privateHeaders, "Retry-After": "300" } });
  }
  try {
    if (version === "2") {
      const secret = process.env.BETTER_AUTH_SECRET?.trim();
      if (!secret) return desktopError("Desktop sync cursor keys are unavailable.", 503);
      const { readDesktopGroup } = await import("@/lib/desktop-replica/projections");
      const inventory = production || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN
        ? async () => {
          try {
            await enforceRateLimit({ prefix: "desktop-artifact-inventory", key: scope.accountId, limit: 30, windowSeconds: 60 });
            const { advanceArtifactInventory } = await import("@/lib/desktop-replica/artifact-inventory");
            return (await advanceArtifactInventory(scope, request.signal)).ready;
          } catch (error) {
            // Inventory is provisional. Let metadata continue to sync and
            // retry the same legacy inventory position on a later pull.
            if (error instanceof RateLimitError) return false;
            reportAppError(new Error("Desktop file inventory could not advance"), {
              source: "desktop-sync/inventory",
              extra: { errorType: error instanceof Error ? error.name : "unknown" },
            });
            return false;
          }
        } : undefined;
      const page = await desktopFeed(scope, cursor, secret, readDesktopGroup, inventory);
      return syncPage(page);
    }
    const page = await desktopPage(scope.accountId, cursor, (knownBlobs, remember) =>
      readDesktopContent(scope, knownBlobs, remember));
    return syncPage(page);
  } catch (error) {
    if (error instanceof ResetDesktopCursor) return desktopError("Offline cursor expired or content changed. Start a new snapshot.", 410);
    // Driver errors can contain parameters, including projected user data.
    reportAppError(new Error("Desktop pull failed"), { source: "desktop-sync/pull",
      extra: { version: version ?? "1", errorType: error instanceof Error ? error.name : "unknown" } });
    return Response.json({ error: "Could not read the offline update. Try again later." },
      { status: 503, headers: { ...privateHeaders, "Retry-After": "15" } });
  }
}

export async function POST(request: Request) {
  const scope = await desktopScope(request);
  if (scope instanceof Response) return scope;
  const reader = request.body?.getReader();
  if (!reader) return desktopError("An offline mutation batch is required.", 400);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let body: unknown;
  try {
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 128 * 1024) return desktopError("The offline mutation batch is too large.", 413);
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch {
    return desktopError("The offline mutation batch must be JSON.", 400);
  } finally { await reader.cancel().catch(() => undefined); }
  const parsed = desktopOperations.safeParse(body);
  if (!parsed.success) return desktopError("Invalid offline memory mutation.", 400);
  try {
    const outcomes = [];
    for (const op of parsed.data.operations) outcomes.push(await applyDesktopMemory(scope, op));
    return Response.json({ outcomes }, { headers: privateHeaders });
  } catch {
    return desktopError("Could not sync offline edits. Retry the same mutation IDs.", 503);
  }
}
