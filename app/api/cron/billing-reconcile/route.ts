import { safeEqualString } from "@/lib/crypto/secrets";
import { replayPendingMetronomeIngest } from "@/lib/billing/pending-ingest";
import { reconcileAgedOpenSandboxes } from "@/lib/billing/sandbox-meter";
import { runCronJob } from "@/lib/observability/cron";
import { reportAppError } from "@/lib/observability/report-error";

export const maxDuration = 300;

function authorizeCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const auth = request.headers.get("authorization");
  return typeof auth === "string" && safeEqualString(auth, `Bearer ${secret}`);
}

async function handle(request: Request) {
  if (!authorizeCron(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [ingest, sandboxes] = await Promise.all([
      replayPendingMetronomeIngest(100),
      reconcileAgedOpenSandboxes(),
    ]);

    return Response.json({
      ok: true,
      ingest,
      sandboxes,
    });
  } catch (err) {
    reportAppError(err, { source: "cron/billing-reconcile" });
    return Response.json(
      {
        error:
          err instanceof Error ? err.message : "Billing reconcile failed",
      },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  return runCronJob("billing-reconcile", () => handle(request));
}

export async function POST(request: Request) {
  return runCronJob("billing-reconcile", () => handle(request));
}
