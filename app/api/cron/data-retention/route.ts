import { safeEqualString } from "@/lib/crypto/secrets";
import { pruneAppendOnlyChatData } from "@/lib/db/retention";
import { pruneDesktopSync } from "@/lib/desktop-replica/retention";
import { collectRetiredArtifactObjects } from "@/lib/library/artifact-catalog";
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
    const pruned = await pruneAppendOnlyChatData();
    await pruneDesktopSync();
    await collectRetiredArtifactObjects();
    return Response.json({ ok: true, pruned });
  } catch (err) {
    reportAppError(err, { source: "cron/data-retention" });
    return Response.json(
      {
        error:
          err instanceof Error ? err.message : "Data retention failed",
      },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  return runCronJob("data-retention", () => handle(request));
}

export async function POST(request: Request) {
  return runCronJob("data-retention", () => handle(request));
}
