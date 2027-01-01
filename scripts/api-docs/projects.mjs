import { z } from "zod";
import { codeAction, codeQuery } from "../../lib/coder/code-review.ts";
import { codeProfileInput } from "../../lib/coder/project-code-model.ts";
import {
  AGENT_MARK_BROWS,
  AGENT_MARK_GAZES,
  AGENT_MARK_SHAPES,
  AGENT_MARK_TALKS,
} from "../../lib/custom-agents/mark.ts";
import { CODER_TIMEOUT_MINUTES, SANDBOX_VCPU_OPTIONS } from "../../lib/sandbox/settings.ts";
import { body, error, id, json, signedIn } from "./schema.mjs";

const str = z.string();
const nullableText = str.nullable();
const instant = z.iso.datetime();
const calendarDate = z.iso.date();
const dateInput = z.string().trim().regex(/^(?:\d{4}-\d{2}-\d{2})?$/).nullable()
  .describe("Calendar date (YYYY-MM-DD), or null or an empty string to clear.");
const timestamps = { createdAt: instant, updatedAt: instant };
const ok = z.object({ ok: z.literal(true) });
const envelope = (key, schema) => z.object({ [key]: schema });
const list = (key, schema) => envelope(key, z.array(schema));
const shortText = max => z.string().trim().min(1).max(max);

const createHeaders = z.object({
  "Idempotency-Key": z.string().min(1).max(255).regex(/\S/).optional()
    .describe("Retry key scoped to the viewer and resource type. Reusing the key returns the previously created resource."),
});
const versionHeaders = z.object({
  "If-Unmodified-Since-Ms": z.string().regex(/^\d+$/).optional()
    .describe("The resource's last observed updatedAt as nonnegative epoch milliseconds, within the JavaScript Date range."),
});
const mutationId = z.string().regex(/^[\w:-]{1,128}$/).optional()
  .describe("Client mutation ID for replaying a create without creating a duplicate.");
const conflict = description => json(description, z.object({
  error: str, code: z.literal("conflict"),
}));
const stale = conflict("The resource changed; reload it before retrying.");
const invalidVersion = error("Invalid If-Unmodified-Since-Ms header.");
const noProject = error("Project not found or not owned by the viewer.");
const noPin = error("Pin not found or not owned by the viewer.");
const noGoal = error("Goal not found on the viewer's project.");
const noNote = error("Note not found on the viewer's project.");
const noLink = error("Link not found on the viewer's project.");
const noFile = error("Project or linked file not found.");
const dbAuth = error("A signed-in viewer and database storage are required.");

const labelColors = ["gray", "red", "orange", "yellow", "green", "blue", "purple", "pink"];
const labelColor = z.enum(labelColors);
const projectStatus = z.enum(["backlog", "planned", "in_progress", "ongoing", "completed", "canceled"]);
const projectPriority = z.enum(["none", "urgent", "high", "medium", "low"]);
const goalStatus = z.enum(["active", "done"]);
const progress = z.enum(["on_track", "ahead", "behind", "at_risk"]);
const label = z.object({ id, name: str, color: labelColor, createdAt: instant });
const labels = list("labels", label);
const project = z.object({
  id, name: str, instructions: str, status: projectStatus, priority: projectPriority,
  startDate: calendarDate.nullable(), targetDate: calendarDate.nullable(),
  iconKey: nullableText, color: labelColor.nullable(), driveName: nullableText,
  labels: z.array(label),
  openIssueCount: z.number().int().nonnegative(),
  resolvedIssueCount: z.number().int().nonnegative(),
  ...timestamps,
});
const projectResponse = envelope("project", project);
const projectMark = {
  iconKey: nullableText.optional().describe("Lowercase kebab-case Lucide key; trimmed and truncated to 64 characters. Blank or null clears it."),
  color: z.enum(["", ...labelColors]).nullable().optional()
    .describe("Project mark color after trimming. Blank or null clears it."),
};
const instructions = str.describe("Text is truncated to 20,000 characters.");
const projectCreate = z.object({
  name: shortText(120), instructions: instructions.nullable().optional(), ...projectMark,
});
const projectPatch = z.object({
  name: shortText(120).optional(), instructions: instructions.optional(), ...projectMark,
  status: projectStatus.optional(), priority: projectPriority.optional(),
  startDate: dateInput.optional(),
  targetDate: dateInput.optional().describe("Calendar date (YYYY-MM-DD); cleared for ongoing projects or when blank or null."),
});
const goal = z.object({
  id, projectId: id.nullable(), projectName: nullableText, title: str,
  status: goalStatus, progressStatus: progress.nullable(),
  targetDate: calendarDate.nullable(), notes: nullableText, ...timestamps,
});
const goalCreate = z.object({
  title: shortText(200), targetDate: dateInput.optional(),
  notes: nullableText.optional().describe("Text is truncated to 20,000 characters."),
});
const goalPatch = goalCreate.partial().extend({
  status: goalStatus.optional().describe("done marks the goal done; other supplied values are normalized to active."),
  projectId: nullableText.optional().describe("Move to another project owned by the viewer, or detach with null or a blank string."),
});
const noteIdentity = z.object({
  id, projectId: id.nullable(), projectName: nullableText, goalId: id.nullable(), title: str,
  updatedAt: instant,
});
const noteSummary = noteIdentity.extend({ preview: nullableText });
const note = noteIdentity.extend({ markdown: str, createdAt: instant });
const noteInput = z.object({
  title: z.string().trim().max(200).optional().describe("An omitted title on creation or a blank title uses today's display date."),
  markdown: str.optional().describe("Markdown is truncated to 200,000 characters."),
});
const notePatch = noteInput.extend({
  projectId: nullableText.optional().describe("Move to another project owned by the viewer, or detach with null or a blank string."),
  goalId: nullableText.optional().describe("Use a goal owned by the viewer, or detach with null or a blank string."),
});
const link = z.object({
  id, projectId: id, title: str, url: z.string().url(),
  sortOrder: z.number().int(), createdAt: instant,
});
const linkInput = z.object({
  title: shortText(200),
  url: z.string().trim().min(1).max(2_000).url({ protocol: /^https?$/ })
    .describe("An HTTP or HTTPS URL."),
});
const activityUpdate = z.object({
  id, projectId: id.nullable(), projectName: nullableText, goalId: id.nullable(),
  goalTitle: nullableText, body: str, progressStatus: progress.nullable(), createdAt: instant,
});
const postedUpdate = activityUpdate.extend({
  parentVersions: z.array(z.object({
    entity: str, before: z.number().int(), after: z.number().int(),
  })).optional().describe("Parent timestamp changes in epoch milliseconds, returned for a mutation-ID post or replay."),
});
const artifact = z.object({
  id, projectId: id, pathname: str, title: str, sortOrder: z.number().int(), createdAt: instant,
});
const artifactList = list("artifacts", artifact);
const fileWrite = z.object({ artifact, path: str, slug: str });
// The frontmatter reader JSON-parses strings from linked Blobs without a
// runtime type guard. Pearl-authored files use strings; older/imported files
// may return another non-null JSON value in either of these fields.
const frontmatterText = z.union([
  str, z.number(), z.boolean(), z.array(z.unknown()), z.record(str, z.unknown()),
]).describe("Normally a string; linked artifacts can supply another non-null JSON value through frontmatter.");
const fileRead = fileWrite.extend({
  title: frontmatterText, slug: frontmatterText,
  content: str.describe("Markdown body without recognized frontmatter."),
});
const issue = z.object({
  id, title: str, description: nullableText,
  status: z.enum(["open", "resolved"]), dueDate: calendarDate.nullable(), reviewDate: calendarDate.nullable(),
  ...timestamps, resolvedAt: instant.nullable(), areaId: id, areaName: str,
  projectId: id.nullable(), goalId: id.nullable(),
  state: z.enum(["active", "dormant", "resolved"]),
  dueSoon: z.boolean().describe("True for an open issue due today or earlier (UTC)."),
});
const agent = z.object({
  id, name: str, instructions: str, accent: str,
  markShape: z.enum(AGENT_MARK_SHAPES), markTalk: z.enum(AGENT_MARK_TALKS),
  markBrows: z.enum(AGENT_MARK_BROWS), markGaze: z.enum(AGENT_MARK_GAZES),
  projectId: id, projectName: nullableText, role: z.enum(["manager", "member"]),
  chatId: id, chatTitle: str, ...timestamps,
});

const pinSettings = z.object({
  vercelProjectId: nullableText, vercelTeamId: nullableText,
  expoProjectId: nullableText, expoUpdateChannel: nullableText,
});
const pinUpdate = pinSettings.partial();
const pin = pinSettings.extend({
  id, userId: id, owner: str, name: str, fullName: str, ...timestamps,
});
const suggestedPin = pinUpdate.extend({ owner: str, name: str });
const pinResponse = envelope("pin", pin);
const repoPart = z.string().trim().regex(/^[A-Za-z0-9_.-]+$/);
const repoFullName = z.string().trim().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
const pinCreate = z.union([
  pinUpdate.extend({ owner: repoPart, name: repoPart, fullName: str.optional() }),
  pinUpdate.extend({ fullName: repoFullName, owner: str.optional(), name: str.optional() }),
]).describe("Supply owner and name or an owner/name string in fullName. If both owner and name are nonblank, they take precedence for creation.");
const projectPinCreate = z.union([
  z.object({ pinId: z.string().trim().min(1) }), pinCreate,
]).describe("An existing pin ID takes precedence. Otherwise a matching pin may be reused, or a new pin is created and linked.");
const projectDetail = z.object({
  project,
  plans: z.tuple([]).describe("Always empty; project files are listed as artifacts."),
  agents: z.array(agent),
  chats: z.array(z.object({ id, title: str, updatedAt: instant })),
  pins: z.array(pin),
  issues: z.array(issue),
  artifacts: z.array(artifact),
  goals: z.array(goal),
  notes: z.array(noteSummary),
  links: z.array(link),
  updates: z.array(activityUpdate),
});

const envTarget = z.enum(["production", "preview", "development"]);
const approval = action => z.object({
  error: z.literal("Approval required."),
  card: z.object({
    action: z.literal(action), owner: str, repo: str, target: str, title: str,
    warnsPhoneApi: z.literal(false), warnsInstalledApp: z.literal(false), summary: str,
  }),
});
const pullRequest = z.object({
  number: z.number().int(), title: str, state: z.enum(["open", "closed", "merged"]),
  draft: z.boolean(), htmlUrl: str, headRef: str, baseRef: str,
});
const deployment = z.object({
  uid: id, url: str, state: str, target: z.enum(["production", "preview", "staging"]).nullable(),
  createdAt: z.number().nullable().describe("Provider creation timestamp in epoch milliseconds."),
});
const pinStatus = z.discriminatedUnion("connected", [
  z.object({
    connected: z.literal(false), pullRequests: z.tuple([]), deployments: z.tuple([]), message: str,
  }),
  z.object({
    connected: z.literal(true), pullRequests: z.array(pullRequest), deployments: z.array(deployment),
    githubError: str.optional(), vercelError: str.optional(),
  }),
]);
const pinResources = z.object({
  domains: z.array(z.object({ name: str, verified: z.boolean(), configured: z.boolean() })),
  envNames: z.array(z.object({ id, key: str, target: z.array(envTarget) })),
  storage: z.array(z.object({
    id, kind: z.enum(["blob", "postgres", "edge-config", "other"]),
    name: str, status: nullableText, region: nullableText,
  })),
  recentErrors: z.array(str),
  error: str.optional(),
});
const pinUsage = z.object({
  teamId: nullableText, periodStart: nullableText, periodEnd: nullableText,
  bandwidthBytes: z.number().nullable(), functionInvocationCount: z.number().nullable(),
  buildMinutes: z.number().nullable(), storageBytes: z.number().nullable(),
  invoiceTotalCents: z.number().int().nullable(),
});
const databaseStatus = z.object({
  branch: nullableText, computeStatus: nullableText, storageBytes: z.number().nullable(),
  tables: z.array(z.object({ schema: str, name: str, approximateRows: z.number().nullable() })).max(200),
});
const databaseResult = z.object({
  pinId: id,
  fields: z.array(str),
  // The projection determines the column names and JSON values.
  rows: z.array(z.record(str, z.unknown())).max(100),
  truncated: z.boolean().describe("The current executor caps rows before this flag is computed; false does not guarantee that all rows were returned."),
});

const folderId = z.uuid();
const folderParent = folderId.nullable();
const folderName = shortText(255).regex(/^[^\0]+$/);
const fileKind = z.enum(["note", "artifact"]);
const folders = z.object({
  folders: z.array(z.object({ id: folderId, name: str, parentId: folderParent })),
  placements: z.array(z.object({ kind: fileKind, id, folderId })),
});
const folderChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), id: folderId, name: folderName, parentId: folderParent }),
  z.object({ action: z.literal("rename"), id: folderId, name: folderName }),
  z.object({ action: z.literal("remove"), id: folderId }),
  z.object({
    action: z.literal("move"), kind: z.enum(["note", "artifact", "folder"]),
    id: z.string().min(1).max(1024).regex(/^[^\0]+$/)
      .describe("Folder or note ID, or Library artifact pathname, according to kind."),
    parentId: folderParent.describe("Destination folder ID, or null for the root."),
  }),
]);
const folderSnapshot = {
  ...json("The viewer's file folder and placement snapshot.", folders),
  headers: { "Cache-Control": { schema: { type: "string", const: "private, no-store" } } },
};

function registerCode(registry) {
  const profileInput = codeProfileInput.extend({
    vcpus: codeProfileInput.shape.vcpus.unwrap().openapi({ enum: [...SANDBOX_VCPU_OPTIONS] }).optional(),
    timeoutMinutes: codeProfileInput.shape.timeoutMinutes.unwrap().openapi({ enum: [...CODER_TIMEOUT_MINUTES] }).optional(),
  });
  const profile = profileInput.extend({ id: z.uuid() });
  const root = { id: z.uuid(), alias: str };
  const sessionRoot = z.discriminatedUnion("kind", [
    z.object({ ...root, kind: z.literal("repo"), repo: str, ref: str, defaultRef: str.optional() }),
    z.object({ ...root, kind: z.literal("folder") }),
  ]);
  const runStatus = z.enum(["running", "succeeded", "failed", "cancelled", "timed_out", "interrupted"]);
  const exitCode = z.number().int().optional();
  const runs = z.array(z.object({ id: z.uuid(), command: str, status: runStatus, output: str, exitCode })).max(20);
  const checkout = {
    branch: str.describe("Empty for a detached HEAD or folder root."),
    head: str.describe("Current commit ID, or empty for a folder root."),
    version: codeQuery.shape.version.unwrap(),
    changes: z.array(z.object({ path: str, status: str, staged: z.boolean() })),
    nextCursor: z.number().int().nonnegative().nullable(),
  };
  const runEvents = z.object({
    runId: z.uuid(), nextCursor: z.number().int().nonnegative(),
    events: z.array(z.discriminatedUnion("type", [
      z.object({ type: z.literal("output"), data: str }),
      z.object({ type: z.literal("status"), status: runStatus, exitCode }),
    ])).min(1).max(2),
  });
  const unavailable = error("Database or Cloud Code is temporarily unavailable.");
  const checkoutErrors = {
    402: error("Cloud sandbox plan required."),
    403: error("Cloud Bash chat, revoked checkout grant, or GitHub access unavailable."),
    404: error("Code session, selected root, or requested run not found."),
    409: error("Checkout or workspace changed, Git operation could not complete, or run is in a conflicting state."),
    410: error("Cloud sandbox expired or its snapshot is unavailable; start a new Code session."),
    413: error("Checkout or diff is too large to review."),
  };
  const code = (method, path, summary, description, request, result, errors = {}) => registry.registerPath({
    method, path, tags: ["Projects"], summary, description, security: signedIn,
    ...(request && { request }),
    responses: {
      200: {
        ...json(summary, result),
        headers: { "Cache-Control": { schema: { type: "string", const: "private, no-store" } } },
      },
      401: error("A signed-in, non-anonymous Pearl account is required."),
      503: unavailable,
      ...errors,
    },
  });
  code("get", "/api/code", "List Cloud Code profiles and sessions",
    "Returns the viewer's saved profiles and Code chats with selected roots, newest updates first. Discovery does not open a sandbox or contact GitHub.",
    undefined, z.object({
      version: z.literal(1),
      capabilities: z.object({ sandbox: z.literal(1), profiles: z.literal(1), files: z.literal(1), git: z.literal(1), runs: z.literal(1) }),
      profiles: z.array(profile),
      sessions: z.array(z.object({
        id: str, title: str, projectId: nullableText, updatedAt: instant, roots: z.array(sessionRoot),
        setup: z.array(str).describe("Commands saved for review, not run automatically."),
      })),
    }));
  code("post", "/api/code", "Create or replace a Cloud Code profile",
    "Omit id to create a profile, or supply an owned profile id to replace its configuration. The repository and branch must be accessible through the viewer's connected GitHub account. Existing checkouts are not retargeted.",
    { body: body(profileInput) }, profile, {
      400: error("Invalid profile, unavailable branch, or a setup command is not allowed."),
      403: error("GitHub repository access is unavailable."),
      404: error("Profile not found or not owned by the viewer."),
      503: error("Database, Cloud Code, or GitHub is temporarily unavailable."),
    });
  code("delete", "/api/code", "Delete a Cloud Code profile",
    "Deletes the owned profile and revokes its repository grants, including for previously created sessions.",
    { query: z.object({ id: z.uuid() }) }, z.object({ deleted: z.literal(true) }), {
      400: error("Invalid profile id."),
      404: error("Profile not found or not owned by the viewer."),
    });

  const params = z.object({ id });
  code("get", "/api/chats/{id}/code", "Read checkout changes, a diff, or run events",
    "Select a root in the owned Cloud Code chat. `changes` is the default and pages changed paths; `diff` requires a relative repository `path`, and `staged=true` selects the staged diff. Both return checkout state and recent runs; a diff also returns `text` and pages by line. An optional `version` checks that the checkout has not changed. `events` requires `runId` and polls JSON for output since the UTF-16 cursor (not a stream), followed by a status event even when there is no new output.",
    { params, query: codeQuery }, z.union([
      z.object({ ...checkout, text: str.optional(), runs }),
      runEvents,
    ]), { 400: error("Invalid query, including missing path for diff or runId for events."), ...checkoutErrors });
  code("post", "/api/chats/{id}/code", "Stage, unstage, commit, run, or cancel in Cloud Code",
    "Supply the selected root and checkout version. `stage` and `unstage` take a relative repository path, and `commit` takes a message and commits locally. `run` starts a detached command and returns its `runId` with the pre-run checkout state. `cancel` targets a specific run in the current sandbox session and returns that run in `runs`; it requires a valid version string but does not compare the checkout version.",
    { params, body: body(codeAction) }, z.union([
      z.object({ ...checkout, runId: z.uuid().optional() }),
      z.object({ runs }),
    ]), { 400: error("Invalid action, version, or a command is not allowed."), ...checkoutErrors });
}

export function registerContracts(registry) {
  registerCode(registry);
  function operation(tag, method, path, summary, success, {
    description, input, required = true, headers, errors, successResponse,
  } = {}) {
    const params = [...path.matchAll(/\{([^}]+)\}/g)].map(([, name]) => [name, id]);
    const hasRequest = params.length || input || headers;
    registry.registerPath({
      method, path, tags: [tag], summary, security: signedIn,
      ...(description && { description }),
      ...(hasRequest && {
        request: {
          ...(params.length && { params: z.object(Object.fromEntries(params)) }),
          ...(input && { body: body(input, required) }),
          ...(headers && { headers }),
        },
      }),
      responses: {
        200: successResponse ?? json(summary, success),
        401: tag === "File Folders" ? error("No authenticated viewer.") : dbAuth,
        ...errors,
      },
    });
  }
  const projects = (method, path, ...options) => operation("Projects", method, `/api/projects${path}`, ...options);
  const catalog = (method, path, ...options) => operation("Project Labels", method, `/api/project-labels${path}`, ...options);
  const workbench = (method, path, ...options) => operation("Workbench", method, `/api/workbench/pins${path}`, ...options);
  const fileFolders = (method, ...options) => operation("File Folders", method, "/api/file-folders", ...options);

  projects("get", "", "List the viewer's projects", list("projects", project));
  projects("post", "", "Create a project", projectResponse, {
    description: "New projects start in backlog with no priority or dates. The create response carries empty labels and zero issue counts.",
    input: projectCreate, headers: createHeaders,
    errors: {
      400: error("Invalid idempotency key, project fields, or project creation failed."),
      409: conflict("The project previously created with this key no longer exists."),
    },
  });
  projects("get", "/{id}", "Get an owned project's details", projectDetail, {
    errors: { 404: noProject },
  });
  projects("patch", "/{id}", "Update an owned project", projectResponse, {
    description: "Omitted properties retain their values. The mutation response uses zero issue counts; the list and detail routes compute those counts.",
    input: projectPatch, required: false, headers: versionHeaders,
    errors: { 400: error("Invalid version header, project fields, or update failed."), 404: noProject, 409: stale },
  });
  projects("delete", "/{id}", "Delete an owned project", ok, {
    headers: versionHeaders, errors: { 400: invalidVersion, 404: noProject, 409: stale },
  });

  catalog("get", "", "List the viewer's project label catalog", labels);
  catalog("post", "", "Create a project label in the viewer's catalog", envelope("label", label), {
    input: z.object({
      name: shortText(40),
      color: z.enum(["", ...labelColors]).optional().describe("Defaults to gray if omitted or empty."),
    }),
    errors: { 400: error("Invalid name or color, duplicate label name, or creation failed.") },
  });
  catalog("delete", "/{id}", "Delete a label from the viewer's catalog", ok, {
    errors: { 404: error("Label not found or not owned by the viewer.") },
  });
  projects("get", "/{id}/labels", "List project labels assigned by the viewer", labels, {
    description: "Returns an empty list when there are no assignments visible to the viewer, including for a missing or unowned project.",
  });
  projects("put", "/{id}/labels", "Replace, assign, or unassign project labels", labels, {
    description: "On an owned project, labelIds replaces all assignments (empty clears them) and takes precedence over addLabelId, then removeLabelId. Replacement IDs are trimmed, deduplicated and blank IDs ignored.",
    input: z.union([
      z.object({ labelIds: z.array(str) }), z.object({ addLabelId: id }), z.object({ removeLabelId: str }),
    ]),
    errors: { 400: error("Missing label operation, unknown label on assign or replace, or update failed."), 404: noProject },
  });

  projects("get", "/{id}/artifacts", "List artifacts linked to an owned project", artifactList, {
    errors: { 404: noProject },
  });
  projects("post", "/{id}/artifacts", "Link a Library artifact to an owned project", envelope("artifact", artifact), {
    input: z.object({ pathname: z.string().trim().min(1).describe("Blob pathname in the viewer's Library artifact scope.") }),
    errors: { 400: error("Missing or out-of-scope pathname, or linking failed."), 404: noProject },
  });
  projects("delete", "/{id}/artifacts/{artifactId}", "Unlink an artifact from a project", ok, {
    description: "Removes the link, not the Library artifact.",
    errors: { 404: error("Project or linked artifact not found.") },
  });

  projects("get", "/{id}/files", "List files linked to an owned project", artifactList, {
    errors: { 404: noProject },
  });
  projects("post", "/{id}/files", "Write a Markdown file in an owned project", fileWrite, {
    description: "Creates or overwrites the generated project file for the normalized slug.",
    input: z.object({
      title: shortText(200),
      markdown: str.optional().describe("Defaults to a title heading; truncated to 200,000 characters."),
      slug: str.optional().describe("Normalized from this value or the title, to at most 80 characters."),
    }),
    errors: { 400: error("Invalid file fields or writing or linking failed."), 404: noProject },
  });
  projects("get", "/{id}/files/{artifactId}", "Read a linked project file", fileRead, {
    errors: { 400: error("The linked Blob content is missing or could not be read."), 404: noFile },
  });
  projects("patch", "/{id}/files/{artifactId}", "Update a linked project file", fileRead, {
    input: z.object({
      title: shortText(200).optional(),
      content: str.optional().describe("Markdown with or without frontmatter; input is truncated to 202,000 characters before parsing."),
    }),
    required: false,
    errors: { 400: error("File link missing, invalid file fields, or reading or writing failed."), 404: noProject },
  });
  projects("delete", "/{id}/files/{artifactId}", "Unlink a file from a project", ok, {
    description: "Removes the link without deleting the Blob.",
    errors: { 404: noFile },
  });
  projects("post", "/{id}/files/{artifactId}", "Prepare a chat for a project file", z.object({ chatId: id, projectId: id }), {
    description: "Creates a chat in the owned project with a pending message about the linked file; this request does not execute the message.",
    input: z.object({ op: z.literal("carryOut") }),
    errors: { 400: error("Unsupported operation, file read failed, or chat creation failed."), 404: noFile },
  });

  projects("get", "/{id}/goals", "List goals on an owned project", list("goals", goal), {
    errors: { 404: noProject },
  });
  projects("post", "/{id}/goals", "Create a goal on an owned project", envelope("goal", goal), {
    input: goalCreate, headers: createHeaders,
    errors: {
      400: error("Invalid idempotency key, goal fields, or goal creation failed."),
      404: noProject,
      409: conflict("The retried goal was deleted or belongs to a different project."),
    },
  });
  projects("get", "/{id}/goals/{goalId}", "Get a goal on an owned project", envelope("goal", goal), {
    errors: { 404: error("Project or goal not found.") },
  });
  projects("patch", "/{id}/goals/{goalId}", "Update a goal on an owned project", envelope("goal", goal), {
    input: goalPatch, required: false, headers: versionHeaders,
    errors: { 400: error("Invalid version header, goal fields, or update failed."), 404: noGoal, 409: stale },
  });
  projects("delete", "/{id}/goals/{goalId}", "Delete a goal on an owned project", ok, {
    headers: versionHeaders,
    errors: { 400: invalidVersion, 404: error("Project or goal not found."), 409: stale },
  });

  projects("get", "/{id}/notes", "List note summaries on an owned project", list("notes", noteSummary), {
    errors: { 404: noProject },
  });
  projects("post", "/{id}/notes", "Create a note on an owned project", envelope("note", note), {
    input: noteInput, required: false, headers: createHeaders,
    errors: {
      400: error("Invalid idempotency key, note fields, or note creation failed."),
      404: noProject,
      409: conflict("The retried note was deleted or belongs to a different project."),
    },
  });
  projects("get", "/{id}/notes/{noteId}", "Read a note on an owned project", envelope("note", note), {
    errors: { 404: error("Project or note not found.") },
  });
  projects("patch", "/{id}/notes/{noteId}", "Update a note on an owned project", envelope("note", note), {
    input: notePatch, required: false, headers: versionHeaders,
    errors: { 400: error("Invalid version header, note fields, or update failed."), 404: noNote, 409: stale },
  });
  projects("delete", "/{id}/notes/{noteId}", "Delete a note on an owned project", ok, {
    headers: versionHeaders,
    errors: { 400: invalidVersion, 404: error("Project or note not found."), 409: stale },
  });

  projects("get", "/{id}/links", "List links on an owned project", list("links", link), {
    errors: { 404: noProject },
  });
  projects("post", "/{id}/links", "Create a link on an owned project", envelope("link", link), {
    input: linkInput.extend({ mutationId }),
    errors: { 400: error("Invalid title, URL, or mutation ID, or creation failed."), 404: noProject },
  });
  projects("get", "/{id}/links/{linkId}", "Get a link on an owned project", envelope("link", link), {
    errors: { 404: error("Project or link not found.") },
  });
  projects("patch", "/{id}/links/{linkId}", "Update a link on an owned project", envelope("link", link), {
    input: linkInput.partial(), required: false,
    errors: { 400: error("Invalid title or URL, or update failed."), 404: noLink },
  });
  projects("delete", "/{id}/links/{linkId}", "Delete a link on an owned project", ok, {
    errors: { 404: error("Project or link not found.") },
  });

  projects("get", "/{id}/pins", "List pins linked to an owned project", list("pins", pin), {
    errors: { 404: noProject },
  });
  projects("post", "/{id}/pins", "Link a Workbench pin to an owned project", pinResponse, {
    input: projectPinCreate,
    errors: { 400: error("Invalid repository fields or pin creation or linking failed."), 404: error("Project or eligible pin not found.") },
  });
  projects("delete", "/{id}/pins/{pinId}", "Unlink a Workbench pin from a project", ok, {
    description: "Removes the project association without deleting the viewer's Workbench pin.",
    errors: { 404: error("Project or linked pin not found.") },
  });

  projects("get", "/{id}/updates", "List updates on an owned project", list("updates", activityUpdate), {
    description: "Includes updates posted to goals under this project.",
    errors: { 404: noProject },
  });
  projects("post", "/{id}/updates", "Post an update to an owned project", envelope("update", postedUpdate), {
    input: z.object({ body: shortText(4_000), mutationId }),
    errors: { 400: error("Invalid text or mutation ID, or posting failed."), 404: noProject },
  });

  workbench("get", "", "List the viewer's Workbench pins", z.object({
    pins: z.array(pin), suggested: suggestedPin.nullable(),
  }), {
    description: "suggested is populated only when the viewer has no pins.",
  });
  workbench("post", "", "Create a Workbench repository pin", pinResponse, {
    input: pinCreate, errors: { 400: error("Invalid repository fields, duplicate repository, or creation failed.") },
  });
  workbench("get", "/{id}", "Get an owned Workbench pin", pinResponse, {
    errors: { 404: noPin },
  });
  workbench("patch", "/{id}", "Update integrations on an owned Workbench pin", pinResponse, {
    description: "Omit fields to retain them, or send null to clear a field.",
    input: pinUpdate, required: false, errors: { 404: noPin },
  });
  workbench("delete", "/{id}", "Delete an owned Workbench pin", ok, {
    errors: { 404: noPin },
  });
  workbench("get", "/{id}/status", "Get pull requests and deployments for an owned pin", z.object({ pin, status: pinStatus }), {
    description: "Missing GitHub connection and per-provider errors are reported inside the status object.",
    errors: { 404: noPin },
  });
  workbench("get", "/{id}/resources", "Get Vercel resources for an owned pin", z.object({ pin, resources: pinResources }), {
    description: "Returns domains, environment variable names (not values), storage metadata, and recent deployment errors. Missing Vercel linkage and upstream failures can be reported inside resources.",
    errors: { 404: noPin, 500: error("The resource payload was refused by the server's sensitive-data check.") },
  });
  workbench("get", "/{id}/usage", "Get Vercel team usage for an owned pin", z.object({
    kind: z.literal("vercel-usage"), pinId: id, usage: pinUsage, pearlBillingPath: z.literal("/api/billing/status"),
  }), {
    description: "Usage belongs to the pin's Vercel team, not Pearl billing. Unavailable metrics are null.",
    errors: { 404: noPin },
  });
  workbench("get", "/{id}/database", "Get database metadata for an owned pin", z.object({ pinId: id, status: databaseStatus }), {
    errors: {
      400: error("Database connection unavailable or metadata could not be loaded."),
      404: noPin,
      500: error("The database status was refused by the server's sensitive-data check."),
    },
  });
  workbench("post", "/{id}/database", "Run a read-only query on an owned pin's database", databaseResult, {
    description: "Accepts a single read-only SELECT (including SELECT with a CTE). Returns at most 100 rows; row keys and values depend on the selected columns.",
    input: z.object({ sql: shortText(4_000) }),
    errors: {
      400: error("Database connection unavailable, query is invalid or disallowed, or execution failed."),
      404: noPin,
      500: error("The query result was refused by the server's sensitive-data check."),
    },
  });
  workbench("post", "/{id}/domains", "Add a domain to an owned pin's Vercel project", z.object({ ...ok.shape, name: str }), {
    input: z.object({ name: z.string().trim().min(1), approved: z.boolean().optional() }),
    errors: {
      400: error("No owned pin with a Vercel project ID, or missing domain name."),
      403: json("Client approval required; show the approval card before submitting an approved request.", approval("domain_add")),
      502: error("Vercel connection or domain addition failed."),
    },
  });
  workbench("post", "/{id}/env", "Set an environment variable on an owned pin's Vercel project", z.object({
    ...ok.shape, id, key: str, target: z.array(envTarget),
  }), {
    input: z.object({
      key: z.string().trim().min(1),
      value: z.string().min(1).openapi({ writeOnly: true, description: "Value to store; omitted from success and approval responses." }),
      target: z.array(envTarget).optional().describe("An omitted or empty array defaults to production."),
      approved: z.boolean().optional(),
    }),
    errors: {
      400: error("No owned pin with a Vercel project ID, or missing key or value."),
      403: json("Client approval required; show the approval card before submitting an approved request.", approval("env_write")),
      502: error("Vercel connection or environment variable write failed."),
    },
  });

  const storageUnavailable = error("The application or database storage is unavailable.");
  fileFolders("get", "Get the viewer's file folders and placements", folders, {
    successResponse: folderSnapshot, errors: { 503: storageUnavailable },
  });
  fileFolders("post", "Change a file folder or placement", folders, {
    input: folderChange, successResponse: folderSnapshot,
    description: "Changes affect only the viewer's Library tree, not project membership or Blob keys. Removing an already absent folder succeeds.",
    errors: {
      400: error("Invalid folder change."),
      404: error("A required folder, note, or artifact does not exist in the viewer's scope."),
      409: error("The folder is not empty or the move would create a folder cycle."),
      503: storageUnavailable,
    },
  });
}
