import { ProjectCodeError, projectCodePatch } from "@/lib/coder/project-code-model";
import { patchProjectCode, projectCodeEnvelope } from "@/lib/db/project-code";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

type Context = { params: Promise<{ id: string }> };

async function handle(request: Request, { params }: Context, patch: boolean) {
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") {
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer || viewer.isAnonymous) return Response.json({ error: "Unauthorized." }, { status: 401 });
  const { id } = await params;
  try {
    if (!patch) return Response.json(await projectCodeEnvelope(viewer.id, id));
    const body = projectCodePatch.safeParse(await request.json().catch(() => null));
    if (!body.success) return Response.json({ error: "Invalid Project Code settings or root." }, { status: 400 });
    return Response.json(await patchProjectCode(viewer.id, id, body.data, request.signal));
  } catch (error) {
    if (!(error instanceof ProjectCodeError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}

export function GET(request: Request, context: Context) {
  return handle(request, context, false);
}

export function PATCH(request: Request, context: Context) {
  return handle(request, context, true);
}
