import { safeEqualString } from "@/lib/crypto/secrets";
import {
  listUserIdsWithScheduledLists,
  spawnDueListsForUser,
} from "@/lib/db/lists";
import { spawnDueRoutinesForUser } from "@/lib/db/responsibilities";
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
    const userIds = await listUserIdsWithScheduledLists();
    let lists = 0;
    let created = 0;
    let skipped = 0;

    for (const userId of userIds) {
      const result = await spawnDueListsForUser(userId);
      const routines = await spawnDueRoutinesForUser(userId);
      lists += result.lists + routines.lists;
      created += result.created + routines.created;
      skipped += result.skipped + routines.skipped;
    }

    return Response.json({
      ok: true,
      users: userIds.length,
      lists,
      created,
      skipped,
    });
  } catch (err) {
    reportAppError(err, { source: "cron/lists-daily" });
    return Response.json(
      { error: err instanceof Error ? err.message : "Lists daily failed" },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  return runCronJob("lists-daily", () => handle(request));
}

export async function POST(request: Request) {
  return runCronJob("lists-daily", () => handle(request));
}
