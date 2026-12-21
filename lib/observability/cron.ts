import { reportAppError } from "@/lib/observability/report-error";
import { flushPearlTracing, withPearlSpan } from "@/lib/observability/otel";
import { flushPostHogServer } from "@/lib/observability/posthog-server";

const HEARTBEAT_ENV: Record<string, string> = {
  "chat-presence": "BETTERSTACK_HEARTBEAT_CHAT_PRESENCE",
  "finance-daily": "BETTERSTACK_HEARTBEAT_FINANCE_DAILY",
  "lists-daily": "BETTERSTACK_HEARTBEAT_LISTS_DAILY",
  "billing-reconcile": "BETTERSTACK_HEARTBEAT_BILLING_RECONCILE",
  "data-retention": "BETTERSTACK_HEARTBEAT_DATA_RETENTION",
  "diagnostics-daily-review": "BETTERSTACK_HEARTBEAT_DIAGNOSTICS_DAILY_REVIEW",
};

async function pingHeartbeat(name: string): Promise<void> {
  const envName = HEARTBEAT_ENV[name];
  const url = envName ? process.env[envName]?.trim() : undefined;
  if (!url) return;
  try {
    await fetch(url, { method: "GET" });
  } catch {
    // Heartbeat ping failure must not fail the cron itself.
  }
}

export async function runCronJob(
  name: string,
  run: () => Promise<Response>,
): Promise<Response> {
  try {
    const response = await withPearlSpan(`cron.${name}`, { "cron.name": name }, run);
    if (response.ok) await pingHeartbeat(name);
    return response;
  } catch (error) {
    reportAppError(error, { source: `cron/${name}` });
    return Response.json({ error: "Cron failed" }, { status: 500 });
  } finally {
    await Promise.all([flushPearlTracing(), flushPostHogServer()]);
  }
}
