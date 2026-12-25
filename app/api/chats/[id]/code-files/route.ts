import { CloudSandboxPlanError } from "@/lib/billing/cloud-sandbox";
import { codeFilesQuery, codeFilesWrite, projectCodeFiles } from "@/lib/coder/project-code-files";
import { ProjectCodeError } from "@/lib/coder/project-code-model";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

type Context = { params: Promise<{ id: string }> };

async function handle(request: Request, { params }: Context, write: boolean) {
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") {
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer || viewer.isAnonymous) return Response.json({ error: "Unauthorized." }, { status: 401 });
  const { id } = await params;
  const scope = { userId: viewer.id, chatId: id };
  try {
    const url = new URL(request.url);
    if (write) {
      const body = codeFilesWrite.safeParse(await request.json().catch(() => null));
      if (!body.success) return Response.json({ error: "Invalid file edit or version." }, { status: 400 });
      return Response.json(await projectCodeFiles(scope, { ...body.data, action: "write" }, request.signal));
    }
    const query = codeFilesQuery.safeParse({
      rootId: url.searchParams.get("rootId"), path: url.searchParams.get("path") ?? "",
      action: url.searchParams.get("action") ?? "list",
    });
    if (!query.success) return Response.json({ error: "Invalid root, path or file action." }, { status: 400 });
    return Response.json(await projectCodeFiles(scope, query.data, request.signal));
  } catch (error) {
    if (error instanceof ProjectCodeError || error instanceof CloudSandboxPlanError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "The Code workspace is temporarily unavailable." }, { status: 503 });
  }
}

export function GET(request: Request, context: Context) {
  return handle(request, context, false);
}

export function PATCH(request: Request, context: Context) {
  return handle(request, context, true);
}
