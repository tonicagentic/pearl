import { z } from "zod";
import { codeApi } from "@/lib/coder/code-api";
import { codeProfileInput, ProjectCodeError } from "@/lib/coder/project-code-model";
import { codeCatalog, deleteCodeProfile, saveCodeProfile } from "@/lib/db/code-profiles";

export function GET(request: Request) {
  return codeApi(request, codeCatalog);
}

export function POST(request: Request) {
  return codeApi(request, async userId => {
    const body = codeProfileInput.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new ProjectCodeError("Invalid Code profile.", 400);
    return saveCodeProfile(userId, body.data, request.signal);
  });
}

export function DELETE(request: Request) {
  return codeApi(request, async userId => {
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get("id"));
    if (!id.success) throw new ProjectCodeError("Invalid Code profile id.", 400);
    return deleteCodeProfile(userId, id.data);
  });
}
