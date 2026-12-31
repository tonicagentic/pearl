import { z } from "zod";

import { CODER_TIMEOUT_MINUTES, SANDBOX_VCPU_OPTIONS } from "@/lib/sandbox/settings";
import { branchName, repoSlug } from "./workspace-git.ts";

const rootId = z.uuid();
const alias = z.string().trim().min(1).max(100)
  .refine(value => !/[\u0000-\u001f\u007f/\\]/.test(value) && value !== "." && value !== "..");
const oneOf = (options: readonly number[]) => z.number().int().refine(value => options.includes(value));

export const MAX_CODE_ROOTS = 8;
export const sandboxSelection = z.discriminatedUnion("kind", [
  z.strictObject({ version: z.literal(1), kind: z.literal("bash") }),
  z.strictObject({ version: z.literal(1), kind: z.literal("code"), profileId: rootId.optional() }),
]);

const setupCommand = z.string().trim().min(1).max(8_000).refine(value => !value.includes("\0"));
export const codeProfileInput = z.strictObject({
  id: rootId.optional(),
  name: z.string().trim().min(1).max(100).refine(value => !/[\u0000-\u001f\u007f]/.test(value)),
  repo: repoSlug, ref: branchName.optional(),
  vcpus: oneOf(SANDBOX_VCPU_OPTIONS).optional(),
  timeoutMinutes: oneOf(CODER_TIMEOUT_MINUTES).optional(),
  setup: z.union([setupCommand, z.array(setupCommand).max(10)]).optional(),
});
export type CodeProfile = z.infer<typeof codeProfileInput>;

export const codeWorkspaceInput = z.strictObject({
  roots: z.array(z.strictObject({ id: rootId, ref: branchName.optional() }))
    .min(1).max(MAX_CODE_ROOTS)
    .refine(roots => new Set(roots.map(root => root.id)).size === roots.length, "Select each root only once."),
});

export const projectCodePatch = z.strictObject({
  defaultEnvironment: z.enum(["cloud", "local"]).optional(),
  cloudVcpus: oneOf(SANDBOX_VCPU_OPTIONS).nullish(),
  cloudTimeoutMinutes: oneOf(CODER_TIMEOUT_MINUTES).nullish(),
  root: z.strictObject({ id: rootId, alias: alias.optional(), defaultRef: branchName.nullish() }).optional(),
  addFolder: z.strictObject({ alias }).optional(),
  removeFolderId: rootId.optional(),
});

export type CodeSettings = {
  defaultEnvironment: "cloud" | "local";
  cloudVcpus?: number;
  cloudTimeoutMinutes?: number;
};

export type CodeRoot =
  | { id: string; alias: string; kind: "repo"; repo: string; defaultRef?: string }
  | { id: string; alias: string; kind: "folder" };

// The project_pin row id is a grant generation. Unlinking and relinking the
// same pin does not give a closed grant back to a previously provisioned VM.
export type CodeSessionRoot =
  | (Extract<CodeRoot, { kind: "repo" }> & { ref: string; grantId: string })
  | Extract<CodeRoot, { kind: "folder" }>;

export type ProjectCodeConfig = {
  settings: CodeSettings;
  repos: Record<string, { alias?: string; defaultRef?: string }>;
  folders: Extract<CodeRoot, { kind: "folder" }>[];
};

export type CodeManifest = {
  projectId: string | null;
  // Missing kind/version denotes a legacy Project Code manifest. Empty
  // roots denote an explicit mode without a preselected checkout.
  version?: 1;
  kind?: "bash" | "code";
  profileId?: string;
  settings?: CodeSettings;
  setup?: string[];
  roots: CodeSessionRoot[];
  /** Never recreate the named VM after it has held a usable working tree. */
  provisioned?: true;
};
export type CodeWorkspaceInput = z.infer<typeof codeWorkspaceInput>;
export type ProjectCodePatch = z.infer<typeof projectCodePatch>;

export class ProjectCodeError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function publicCodeRoot(root: CodeSessionRoot) {
  if (root.kind === "folder") return root;
  const { grantId: _grant, ...publicRoot } = root;
  return publicRoot;
}

export function codeRootDirectory(root: Pick<CodeRoot, "id">) {
  return `/vercel/sandbox/code/${rootId.parse(root.id)}`;
}

/** Separate Drive, not a mount of a subdirectory of the shared project Drive. */
export function codeFolderDrive(root: Pick<CodeRoot, "id">) {
  return `pearl-code-folder-${rootId.parse(root.id)}`;
}
