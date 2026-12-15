import { NextResponse } from "next/server";
import { patchUserProfile } from "@/lib/db/profile";
import { suggestProfile, validateItem } from "@/lib/memory/import-review";

import {
  MemoryInputError,
  type MemoryOp,
} from "@/lib/memory/file-document";
import {
  listProfileMemory,
  MemoryUnavailableError,
  mutateProfileMemory,
} from "@/lib/memory/profile-document";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

/**
 * Settings lists all owned facts. Model context only contains a scoped subset.
 */

async function requireScope(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer || viewer.isAnonymous) return null;
  return { authMode: setupStatus.authMode, userId: viewer.id };
}

function failure(error: unknown) {
  if (error instanceof MemoryInputError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof MemoryUnavailableError) {
    const status = error.reason === "conflict" ? 409 : 503;
    return NextResponse.json({ error: error.message }, { status });
  }
  return NextResponse.json(
    { error: "Could not update memory." },
    { status: 500 },
  );
}

export async function GET(request: Request) {
  const scope = await requireScope(request);
  if (!scope) {
    return NextResponse.json(
      { error: "Sign in to manage memory." },
      { status: 401 },
    );
  }

  try {
    return NextResponse.json(
      await listProfileMemory(scope.authMode, scope.userId),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  const scope = await requireScope(request);
  if (!scope) {
    return NextResponse.json(
      { error: "Sign in to manage memory." },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  let op: MemoryOp;
  try {
    if (body.op === "promote" && body.approved === true) {
      const { entries } = await listProfileMemory(scope.authMode, scope.userId);
      const entry = entries.find(e => e.index === body.index && e.source === "legacy");
      const suggestion = entry && suggestProfile(entry.text);
      if (!entry || !suggestion || entry.revision !== body.expectedRevision ||
          typeof body.after !== "string" || !(body.before === null || typeof body.before === "string")) {
        throw new MemoryInputError("Review this memory again before moving it to Profile.");
      }
      const { field } = suggestion;
      if (body.before !== body.after) {
        validateItem({ type: "profile", field, before: body.before, after: body.after, approved: true });
      }
      // A rejected or stale Profile patch leaves the original fact intact.
      await patchUserProfile(scope.userId, { [field]: body.after }, { [field]: body.before });
      op = { type: "remove", index: entry.index, expectedSource: "legacy", expectedRevision: entry.revision };
    } else {
      op = parseOp(body);
    }
  } catch (error) {
    return failure(error);
  }

  try {
    return NextResponse.json(
      await mutateProfileMemory(scope.authMode, scope.userId, op),
    );
  } catch (error) {
    return failure(error);
  }
}

function parseOp(body: Record<string, unknown>): MemoryOp {
  const op = body.op;
  const { expectedRevision, pinned } = body;
  if (expectedRevision !== undefined && (typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) throw new MemoryInputError("Invalid revision.");
  if (pinned !== undefined && typeof pinned !== "boolean") throw new MemoryInputError("Invalid pin.");
  if (op === "history" && typeof body.enabled === "boolean") return { type: "history", enabled: body.enabled };
  if (op === "pin" && typeof pinned === "boolean") return { type: "pin", pinned, index: readIndex(body.index), expectedRevision };
  if (op === "clear") {
    return { type: "clear", expectedVersion: body.expectedVersion === undefined ? undefined : readIndex(body.expectedVersion) };
  }
  if (op === "remove") return { type: "remove", index: readIndex(body.index), expectedRevision };
  if (op === "add") {
    if (typeof body.text !== "string") {
      throw new MemoryInputError("Memory text is required.");
    }
    return { type: "add", text: body.text, pinned };
  }
  if (op === "update") {
    if (typeof body.text !== "string") {
      throw new MemoryInputError("Memory text is required.");
    }
    return { type: "update", index: readIndex(body.index), text: body.text, expectedRevision };
  }
  throw new MemoryInputError("Unknown memory operation.");
}

function readIndex(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new MemoryInputError("Memory index is invalid.");
  }
  return value;
}
