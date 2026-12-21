import { safeEqualString } from "@/lib/crypto/secrets";
import { runPrivateDiagnosticsDailyReview } from "@/lib/diagnostics/trace-export";
import { runCronJob } from "@/lib/observability/cron";

export const maxDuration = 120;

export async function GET(request: Request) {
  return runCronJob("diagnostics-daily-review", async () => {
    const secret = process.env.CRON_SECRET?.trim();
    if (
      !secret ||
      !safeEqualString(
        request.headers.get("authorization") ?? "",
        `Bearer ${secret}`,
      )
    ) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const result = await runPrivateDiagnosticsDailyReview();
    return Response.json(result);
  });
}
