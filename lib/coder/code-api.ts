import { CloudSandboxPlanError } from "@/lib/billing/cloud-sandbox";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { ProjectCodeError } from "./project-code-model.ts";

export async function codeApi(request: Request, handle: (userId: string) => Promise<unknown>) {
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") {
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer || viewer.isAnonymous) return Response.json({ error: "Unauthorized." }, { status: 401 });
  try {
    return Response.json(await handle(viewer.id), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof ProjectCodeError || error instanceof CloudSandboxPlanError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Cloud Code is temporarily unavailable." }, { status: 503 });
  }
}
