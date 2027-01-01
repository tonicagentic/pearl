import { randomUUID } from "node:crypto";
import { issueSignedToken, list, presignUrl } from "@vercel/blob";
import { artifactsPrefix } from "@/agent/lib/artifacts";
import { getPrivateBlobIdentity } from "@/lib/blob/identity";
import { deletePrivateBlobs } from "@/lib/blob/private";
import { mimeTypeForPath } from "@/lib/design/file-preview";
import { MAX_INLINE_ARTIFACT_BYTES, uploadProblem, validUploadId } from "@/lib/library/artifact-upload";
import {
  matchesArtifactType, publishUpload, readUpload, stagingPath, stagingPrefix, uploadPath,
} from "@/lib/library/artifact-upload-server";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const TTL = 15 * 60_000;
const failure = (error: string, status = 400) => Response.json({ error }, { status });

// The client may have been killed between PUT and completion. Only sweep
// expired staging files for this account; never touch published artifacts.
async function cleanAbandoned(prefix: string) {
  const page = await list({ prefix: stagingPrefix(prefix), limit: 100 });
  await deletePrivateBlobs(page.blobs
    .filter((blob) => blob.uploadedAt.getTime() < Date.now() - TTL * 2)
    .map((blob) => blob.pathname));
}

async function prepare(pathname: string, attempt: string, size: number, contentType: string) {
  const validUntil = Date.now() + TTL;
  const limits = { allowedContentTypes: [contentType], maximumSizeInBytes: size };
  const token = await issueSignedToken({ pathname, validUntil, operations: ["put", "delete"], ...limits });
  const [put, cancel] = await Promise.all([
    presignUrl(token, {
      operation: "put", pathname, access: "private", validUntil, ...limits,
      addRandomSuffix: false, allowOverwrite: false,
    }),
    presignUrl(token, { operation: "delete", pathname, access: "private", validUntil }),
  ]);
  // Only these two single-object capabilities leave the server. Cancellation
  // still works after logout, without using the next account's credentials.
  return Response.json({
    attempt, putUrl: put.presignedUrl, cancelUrl: cancel.presignedUrl,
    headers: {
      "content-type": contentType, "x-content-type": contentType,
      "x-vercel-blob-access": "private", "x-api-version": "12",
    },
  }, { headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: Request) {
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") return failure("Storage unavailable.", 503);
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) return failure("Not signed in.", 401);
  const prefix = artifactsPrefix({ principalId: viewer.id, principalType: "user" });
  if (!prefix) return failure("No artifact scope.", 403);

  const input = await request.json().catch(() => null);
  if (!input || typeof input.name !== "string" || typeof input.id !== "string"
    || !Number.isSafeInteger(input.size) || input.size <= MAX_INLINE_ARTIFACT_BYTES
    || uploadProblem(input.name, input.size)) return failure("Invalid upload. Choose a file up to 25 MB.");
  const { action, id, name, size } = input;
  const pathname = uploadPath(prefix, id, name);
  if (!pathname) return failure("Invalid file name or upload ID.");
  const attempt = action === "prepare" ? randomUUID() : input.attempt;
  if (typeof attempt !== "string" || !validUploadId(attempt)) return failure("Invalid upload attempt.");
  const staging = stagingPath(prefix, pathname, size, attempt);
  const contentType = mimeTypeForPath(name);

  try {
    if (action === "prepare") {
      const [response] = await Promise.all([
        prepare(staging, attempt, size, contentType),
        cleanAbandoned(prefix).catch(() => undefined),
      ]);
      return response;
    }
    if (action !== "complete") return failure("Unknown upload action.");
    try {
      const staged = await getPrivateBlobIdentity(staging, { abortSignal: request.signal });
      if (staged?.statusCode !== 200) return failure("Upload not found. Retry the transfer.", 404);
      const { blob, stream } = staged;
      if (blob.pathname !== staging || blob.size !== size || blob.contentType.split(";")[0] !== contentType
        || blob.uploadedAt.getTime() < Date.now() - TTL) {
        await stream.cancel();
        return failure("Upload expired or incomplete. Retry the transfer.", 422);
      }
      const bytes = await readUpload(stream, size);
      if (!bytes || bytes.length !== size || !await matchesArtifactType(name, bytes)) {
        return failure("File contents do not match the extension. Text must be UTF-8.", 415);
      }
      // Publish the bytes we actually validated, never a second read of a
      // client-writable staging key. The final key is create-only.
      return await publishUpload(viewer.id, pathname, bytes, request.signal);
    } finally {
      await deletePrivateBlobs([staging]);
    }
  } catch {
    return failure("Could not finish the upload. Check your connection and retry.", 503);
  }
}
