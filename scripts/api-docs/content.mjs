import { z } from "zod";
import { DIRECTORY_CATEGORIES } from "../../lib/directory/shared.ts";
import {
  MAX_ARTIFACT_BYTES, MAX_EDITABLE_CHARS, MAX_INLINE_ARTIFACT_BYTES, validArtifactName,
} from "../../lib/library/artifact-upload.ts";
import { body, error, id, json, publicAccess, signedIn, text } from "./schema.mjs";

const str = z.string();
const nullableString = str.nullable();
const timestamp = z.iso.datetime();
const integer = z.number().int();
const ok = z.object({ ok: z.literal(true) });
const oneFlag = z.literal("1").optional();
const idParams = z.object({ id });
const binary = { schema: { type: "string", format: "binary" } };
const fileContent = { "application/octet-stream": binary, "*/*": binary };
const header = (description, schema = { type: "string" }) => ({ description, schema });
const cacheControl = (value) => header("Response cache policy.", { type: "string", const: value });
const privateCache = { "Cache-Control": cacheControl("private, no-store") };
const noSniff = header("Do not infer the body media type.", { type: "string", const: "nosniff" });
const activeContentPolicy = header("Sandbox policy for active web content.");
const disposition = header("File name and disposition for the response.");
const etag = header("Current artifact version (ETag).");
const withHeaders = (response, headers) => ({ ...response, headers: { ...response.headers, ...headers } });
const rateLimited = (description) => withHeaders(error(description), {
  "Retry-After": header("Seconds until the rate limit resets.", { type: "integer", minimum: 1 }),
});

function registerArtifacts(add) {
  const tag = "Artifacts";
  const path = "/api/artifacts";
  const pathname = id.describe("Exact pathname of an artifact in the caller's private Library.");
  const uploadId = z.uuidv4().describe("Stable upload ID; reuse it for retries of the same file.");
  const name = str.min(1).max(180).refine(validArtifactName).describe(
    "A valid, trimmed, single file name for an editable text/code or Markdown file, PDF, supported Office document, PNG, JPEG, GIF, or WebP.",
  );
  const storage = error("Database-backed artifact storage is unavailable");
  const unauthorized = error("Sign-in required");
  const invalidPath = error("Missing, malformed, or out-of-scope artifact pathname");
  const published = z.object({ pathname, etag: str });

  add(tag, "get", path, "List private Library artifacts and project links", {
    responses: {
      200: json("Caller-owned artifacts and their project links", z.object({
        artifacts: z.array(z.object({
          pathname, basename: str, size: integer.nonnegative(), uploadedAt: timestamp, kind: z.enum(["image", "file"]),
        })),
        projectLinks: z.array(z.object({ pathname, projectId: str, projectName: str, title: str })),
      })),
      401: unauthorized,
      403: error("The viewer has no artifact scope"),
      500: error("Unable to list artifacts"),
      503: storage,
    },
  });
  add(tag, "post", path, "Upload raw bytes to the private Library", {
    description: "Send a nonempty raw file of at most 3 MiB. The file name and bytes determine the media type; the request Content-Type does not select it. Retrying the same ID and name succeeds only if the stored bytes still match.",
    request: {
      query: z.object({ id: uploadId, name }),
      headers: z.object({ "Content-Length": integer.nonnegative().optional().describe("If provided, sizes above 3 MiB are rejected before streaming.") }),
      body: { required: true, content: fileContent },
    },
    responses: {
      200: json("Newly published artifact or identical upload", published),
      400: error("Invalid file name, upload ID, or artifact scope"),
      401: unauthorized,
      409: error("The existing artifact has different content"),
      413: error("The raw body is empty or exceeds 3 MiB"),
      415: error("File bytes do not match the extension, or text is not UTF-8"),
      503: storage,
    },
  });
  add(tag, "delete", path, "Delete a private Library artifact", {
    description: "Also removes its project links, folder placement, and file chat turns.",
    request: { body: body(z.object({ pathname })) },
    responses: {
      200: json("Artifact deleted", ok),
      400: error("Invalid JSON or artifact pathname"),
      401: unauthorized,
      500: error("Unable to delete the artifact or related records"),
      503: storage,
    },
  });
  add(tag, "get", `${path}/content`, "Stream private artifact content", {
    description: "Streams stored bytes with the artifact's media type, falling back to application/octet-stream. Active web content receives a sandbox policy.",
    request: { query: z.object({
      pathname,
      download: str.optional().describe("Any nonempty value adds an attachment disposition; use `1`."),
    }) },
    responses: {
      200: withHeaders({ description: "Stored artifact bytes", content: fileContent }, {
        ...privateCache, ETag: etag, "Content-Disposition": disposition,
        "X-Content-Type-Options": noSniff, "Content-Security-Policy": activeContentPolicy,
      }),
      400: invalidPath,
      401: unauthorized,
      404: error("Artifact not readable from storage"),
      500: error("Unable to read the artifact"),
      503: storage,
    },
  });
  add(tag, "put", `${path}/content`, "Save editable artifact text", {
    description: "Only editable UTF-8 artifacts are accepted. Send the previous ETag when changing the content; an unchanged body returns the current version without rewriting the file.",
    request: {
      headers: z.object({ "If-Match": str.optional().describe("ETag from the prior read; compared as returned.") }),
      body: body(z.object({ pathname, content: str.max(MAX_EDITABLE_CHARS) })),
    },
    responses: {
      200: withHeaders(json("Saved or unchanged artifact", published.extend({
        ok: z.literal(true), basename: str.describe("Path relative to the viewer's artifact prefix, including any nested segments."),
      })), { ETag: etag }),
      400: error("Invalid JSON, pathname, or missing string content"),
      401: unauthorized,
      404: error("Artifact does not exist or is not editable"),
      409: error("Artifact version changed"),
      413: error("Stored or submitted content is too large to edit"),
      415: error("Stored or submitted content is not valid editable UTF-8 text"),
      500: error("Unable to save the artifact"),
      503: storage,
    },
  });
  const stagedFile = z.object({
    id: uploadId, name, size: integer.min(MAX_INLINE_ARTIFACT_BYTES + 1).max(MAX_ARTIFACT_BYTES)
      .describe("Exact number of file bytes; over 3 MiB and at most 25 MiB."),
  });
  add(tag, "post", `${path}/upload`, "Prepare or complete a staged private artifact upload", {
    description: "Prepare returns URLs scoped to one private staging attempt and the headers required for the upload. PUT the raw bytes to `putUrl`, then complete using the same ID, name, size and returned attempt within 15 minutes. `cancelUrl` is for DELETE of the staged object. Only completion publishes into the caller's Library; it verifies the staged metadata and bytes and never overwrites a different final file.",
    request: { body: body(z.discriminatedUnion("action", [
      stagedFile.extend({ action: z.literal("prepare") }),
      stagedFile.extend({ action: z.literal("complete"), attempt: z.uuidv4() }),
    ])) },
    responses: {
      200: withHeaders(json("Staging instructions for prepare, or published artifact for complete", z.union([
        z.object({
          attempt: z.uuidv4(), putUrl: z.url(), cancelUrl: z.url(),
          headers: z.object({
            "content-type": str, "x-content-type": str,
            "x-vercel-blob-access": z.literal("private"), "x-api-version": z.literal("12"),
          }),
        }),
        published,
      ])), { "Cache-Control": header("`private, no-store` on the prepare response.") }),
      400: error("Invalid action, size, upload ID, attempt, or file name"),
      401: unauthorized,
      403: error("The viewer has no artifact scope"),
      404: error("Staged upload not found"),
      409: error("The existing artifact has different content"),
      415: error("Staged file bytes do not match the extension, or text is not UTF-8"),
      422: error("Staged upload expired or has mismatched metadata"),
      503: error("Artifact storage or upload completion is unavailable"),
    },
  });
}

function registerAttachmentsAndDirectory(add) {
  add("Attachments", "post", "/api/attachments", "Upload a chat attachment", {
    description: "Requires a non-anonymous Pearl user with durable storage. The original is archived privately when Blob storage is available. Supported raster images may receive a signed 24-hour URL; PDF extraction or archiving can fail without failing the attachment registration.",
    request: { body: {
      required: true,
      content: { "multipart/form-data": {
        schema: { type: "object", required: ["file"], properties: {
          file: { ...binary.schema, description: "One file, at most 10 MiB." },
        } },
        encoding: { file: { contentType: "image/*, text/*, application/pdf, application/json, application/csv" } },
      } },
    } },
    responses: {
      200: json("Registered attachment and any available PDF extraction or Blob URL", z.object({
        name: str, mediaType: str, byteLength: integer.nonnegative(), attachmentId: z.uuidv4(),
        blobUrl: nullableString, blobError: nullableString, pdfType: nullableString,
        pages: integer.nonnegative().nullable().describe("PDF page count, not the extracted pages."),
        extractedText: nullableString, extractionNote: nullableString,
      })),
      400: error("Expected multipart/form-data with a file part"),
      401: error("Sign-in required"),
      403: error("Anonymous users cannot upload"),
      413: error("Attachment exceeds 10 MiB"),
      415: error("Unsupported file-part media type"),
      429: rateLimited("More than 30 uploads per minute for the viewer"),
      503: error("Database-backed storage is unavailable"),
    },
  });

  const tag = "Directory";
  const path = "/api/directory/listings";
  add(tag, "get", path, "List approved public directory entries", {
    description: "Returns only approved listings, sorted by name, without private contact information. Returns an empty list when the database is not configured.",
    security: publicAccess,
    responses: {
      200: json("Public listings", z.object({ listings: z.array(z.object({
        id: str, name: str, slug: str, category: str, city: str, region: nullableString,
        country: str, description: str, website: nullableString, instagram: nullableString,
      })) })),
      500: error("Unable to load public listings"),
    },
  });
  add(tag, "post", path, "Submit a directory listing for approval", {
    description: "Anyone can submit a listing. It remains pending until approved; contact email and phone are not published. Provide at least one nonblank contact method. A website must resolve to an HTTP(S) URL; Instagram also accepts a handle.",
    security: publicAccess,
    request: { body: body(z.object({
      name: str.regex(/\S/).max(200), category: z.enum(DIRECTORY_CATEGORIES), city: str.regex(/\S/).max(120),
      description: str.regex(/\S/).max(2000), region: nullableString.optional(),
      country: nullableString.optional().describe("Defaults to US when omitted or blank."),
      website: str.max(400).nullish(), instagram: str.max(400).nullish(),
      contactEmail: nullableString.optional(), contactPhone: nullableString.optional(),
      companyWebsite: str.optional().describe("Reserved form field; leave empty."),
    })) },
    responses: {
      200: json("Submission accepted; saved listings include an ID and slug", z.union([
        ok.extend({ id: str, slug: str }),
        ok,
      ])),
      400: error("Invalid JSON, an invalid or missing listing field, or no usable contact method"),
      429: rateLimited("More than five submissions per hour per IP"),
      500: error("Unable to save the listing"),
      503: error("Directory database is not configured"),
    },
  });
}

function registerDriveAndFileChat(add) {
  const proxyHeaders = {
    ...privateCache, "Content-Disposition": disposition, "X-Content-Type-Options": noSniff,
    "Content-Security-Policy": activeContentPolicy,
    "Accept-Ranges": header("Upstream range units; defaults to bytes."),
    "Content-Length": header("Upstream content length, when available.", { type: "integer", minimum: 0 }),
    "Content-Range": header("Upstream byte range, when available."),
  };
  const metadata = json("Drive metadata", z.object({ file: z.object({
    id: str, name: str, mimeType: str, modifiedTime: nullableString, webViewLink: nullableString,
    size: nullableString.describe("File size in bytes, encoded as a decimal string when supplied by Drive."),
    owner: nullableString,
  }) }));
  add("Google Drive", "get", "/api/drive/files/{fileId}", "Read a Google Drive file through Pearl", {
    description: "Uses the viewer's connected Drive account and its file permissions. Pearl's configured password or local-development viewer also applies when that mode is active. `meta=1` takes precedence and returns JSON metadata. Google-native files are exported as UTF-8 plain text; their downloads require `export=text`. Other files stream with their stored media type (or application/octet-stream), which can itself be JSON, and forward a valid Range; a known size above 50 MiB is refused.",
    request: {
      params: z.object({ fileId: str.regex(/^[a-zA-Z0-9_-]{10,128}$/) }),
      query: z.object({ meta: oneFlag, download: oneFlag, export: z.literal("text").optional() }),
      headers: z.object({ Range: str.optional().describe("Bytes range such as `bytes=0-1023`; ignored if malformed or not streaming Drive media.") }),
    },
    responses: {
      200: withHeaders({
        description: "JSON metadata, UTF-8 text export, or streamed original media. Proxy headers apply to text and media, not metadata.",
        content: { ...fileContent, ...metadata.content, ...text("Google-native export").content },
      }, proxyHeaders),
      206: withHeaders({ description: "Partial response from Drive", content: fileContent }, proxyHeaders),
      400: error("Invalid Drive ID, or a request to preview or download a folder"),
      401: error("Sign-in required"),
      403: error("No usable Drive connection or Drive denied access"),
      404: error("Drive file not found"),
      413: error("The reported Drive file size exceeds 50 MiB"),
      415: error("Native Google file download requires export=text"),
      502: error("Drive request or export failed, including upstream range rejection"),
      503: error("Pearl is not ready"),
    },
  });

  // The runtime validator is private to the route module; mirror its wire
  // variants without loading the handler's database and authentication stack.
  const target = z.object({ kind: z.enum(["note", "artifact"]), fileId: str.min(1).max(1024) });
  const content = str.max(MAX_EDITABLE_CHARS);
  const turnId = str.uuid();
  const turn = z.object({ id: str, message: str, reply: str, undone: z.boolean(), canUndo: z.boolean() });
  const turns = z.array(turn);
  add("File Chat", "post", "/api/file-chat", "Read or update a file chat turn", {
    description: "Actions are scoped to the viewer and file. `begin` checks the current file content and binds a turn to a session ID. `finish` records the reply and commits any staged edit; `undo` reverts a still-current edit. `history` returns up to 100 completed turns in chronological order.",
    request: { body: body(z.discriminatedUnion("action", [
      target.extend({ action: z.literal("history") }),
      target.extend({
        action: z.literal("begin"), content, sessionId: str.min(1).max(512),
        message: str.trim().min(1).max(64_000), selection: content.optional(),
      }),
      target.extend({ action: z.literal("finish"), content, turnId, reply: str.min(1).max(200_000) }),
      target.extend({ action: z.literal("undo"), content, turnId }),
    ])) },
    responses: {
      200: json("Turn ID for begin; turns for history, finish or undo, with a change snapshot when applicable", z.union([
        z.object({ turnId }),
        z.object({ turns, change: z.object({ content: str, version: str, updatedAt: timestamp }).optional() }),
      ])),
      400: error("Invalid file chat action or payload"),
      401: error("Sign-in required"),
      404: error("Missing turn, missing file, or noneditable artifact"),
      409: error("Stale content or version, reused or expired session, or no current edit to undo"),
      413: error("File content is too large to edit"),
      415: error("File content is not valid editable UTF-8 text"),
      503: error("Database-backed file chat is unavailable"),
    },
  });
}

function registerWiki(add) {
  const tag = "Wiki";
  const path = "/api/wiki";
  const pagePath = `${path}/{id}`;
  const pageKind = z.enum(["page", "instruction"]);
  const meta = z.object({
    id: str, parentId: nullableString, sortIndex: integer, version: integer, pageKind,
    title: str, deletedAt: timestamp.nullable(), createdAt: timestamp, updatedAt: timestamp,
  });
  const page = meta.extend({ markdown: str });
  const pageEnvelope = z.object({ page });
  const pages = z.object({ pages: z.array(meta) });
  const titleAndBody = {
    title: str.trim().max(200).optional().describe("Up to 200 characters after trimming; a blank title becomes Untitled."),
    markdown: str.max(200_000).optional(),
  };
  const wiki = (method, path, summary, operation) => add(tag, method, path, summary, {
    ...operation,
    responses: {
      401: error("A signed-in, non-anonymous Pearl user and database-backed storage are required"),
      ...(method !== "delete" && { 503: error("Wiki encryption is unavailable") }),
      ...operation.responses,
    },
  });
  const wikiError = error("The Wiki request could not be completed");

  wiki("get", path, "List Wiki page metadata or bootstrap the Wiki", {
    description: "`trash=1` lists deleted pages and takes precedence over `bootstrap=1`. Bootstrap can initialize a first page and returns the page ID to open.",
    request: { query: z.object({ trash: oneFlag, bootstrap: oneFlag }) },
    responses: {
      200: json("Page tree metadata; bootstrap also returns openPageId", z.union([
        pages.extend({ openPageId: str }), pages,
      ])),
      400: wikiError,
    },
  });
  wiki("post", path, "Create a Wiki page", {
    description: "An empty body creates a root page titled Untitled. Omit `pageKind` for a regular page; use `instruction` for an instruction page. Reuse an optional mutation ID for retries of the same create.",
    request: { body: body(z.object({
      ...titleAndBody, parentId: nullableString.optional(), pageKind: pageKind.optional(),
      mutationId: str.regex(/^[\w:-]{1,128}$/).optional(),
    }), false) },
    responses: {
      200: json("Created or previously created page", pageEnvelope),
      400: error("Invalid mutation ID, title or markdown limit, or other Wiki request error"),
      404: error("Parent page not found"),
      409: error("The page created by this mutation ID was deleted"),
    },
  });
  wiki("get", pagePath, "Read a Wiki page", {
    request: { params: idParams, query: z.object({
      trash: oneFlag.describe("Allow reading a deleted page as well as a live page."),
    }) },
    responses: {
      200: json("Wiki page with decrypted markdown", pageEnvelope),
      400: wikiError,
      404: error("Page is missing or deleted"),
    },
  });
  wiki("patch", pagePath, "Save a versioned Wiki page", {
    description: "Omitted text fields keep their current values. A stale version on a changed save returns the current page; an identical save succeeds without creating a revision.",
    request: { params: idParams, body: body(z.object({ ...titleAndBody, expectedVersion: z.number() })) },
    responses: {
      200: json("Saved page and whether the edit coalesced with the latest revision", pageEnvelope.extend({ coalesced: z.boolean() })),
      400: error("Missing or invalid expectedVersion, text limit, or other Wiki request error"),
      404: error("Live page not found"),
      409: json("Version conflict with the current page", pageEnvelope.extend({ error: z.literal("Conflict"), conflict: z.literal(true) })),
    },
  });
  wiki("delete", pagePath, "Move a Wiki page and its descendants to trash", {
    request: { params: idParams },
    responses: {
      200: json("Page subtree moved to trash", ok),
      400: wikiError,
      404: error("Live page not found"),
    },
  });
  wiki("post", `${pagePath}/move`, "Move or reorder a Wiki page", {
    description: "A null or omitted parent moves the page to the root. The sort index is rounded down and clamped at zero. The result is page metadata without markdown.",
    request: { params: idParams, body: body(z.object({ parentId: nullableString.optional(), sortIndex: z.number() })) },
    responses: {
      200: json("Moved page metadata", z.object({ page: meta })),
      400: error("Invalid sort index, cyclic move, or other Wiki request error"),
      404: error("Live page or target parent not found"),
    },
  });
  wiki("post", `${pagePath}/restore`, "Restore a historical revision to a live Wiki page", {
    description: "Creates a revision when content changes. If no version is supplied, the version read at the beginning of the restore is used.",
    request: { params: idParams, body: body(z.object({
      revisionId: str.trim().min(1), expectedVersion: integer.min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    })) },
    responses: {
      200: json("Restored page", pageEnvelope),
      400: error("Invalid revision ID, page version, or other Wiki request error"),
      404: error("Live page or revision not found"),
      409: error("Page changed while restoring"),
    },
  });
  wiki("get", `${pagePath}/revisions`, "List Wiki page revisions", {
    request: { params: idParams },
    responses: {
      200: json("Revisions newest first, including each revision's title and markdown", z.object({
        revisions: z.array(z.object({
          id: str, pageId: str, version: integer, title: str, markdown: str,
          actor: z.enum(["user", "agent"]), createdAt: timestamp,
        })),
      })),
      400: wikiError,
      404: error("Page not found"),
    },
  });
  wiki("post", `${pagePath}/trash/restore`, "Restore a Wiki page from trash", {
    description: "Restores descendants deleted in the same batch, not independently deleted pages. If the original parent is unavailable, the page is restored at the root.",
    request: { params: idParams },
    responses: {
      200: json("Restored page", pageEnvelope),
      400: wikiError,
      404: error("Trashed page not found"),
    },
  });
  wiki("get", `${path}/export`, "Download the live Wiki as a ZIP archive", {
    description: "Exports live pages as Markdown files. An empty Wiki produces a README inside the archive.",
    responses: {
      200: withHeaders({ description: "Wiki Markdown archive", content: { "application/zip": binary } }, {
        "Content-Disposition": header('Attachment named `pearl-wiki-YYYY-MM-DD.zip`.'),
        "Cache-Control": cacheControl("no-store"),
      }),
      400: wikiError,
    },
  });
  wiki("get", `${path}/search`, "Search live Wiki page titles and bodies", {
    request: { query: z.object({ q: str.optional().describe("Case-insensitive text; a blank query returns no hits.") }) },
    responses: {
      200: json("Up to 20 matching pages with snippets", z.object({
        hits: z.array(z.object({ id: str, title: str, snippet: str, parentId: nullableString })).max(20),
      })),
      400: wikiError,
    },
  });
}

function registerDiscovery(add) {
  add("Workspace Search", "get", "/api/search", "Search the caller's workspace", {
    description: "Searches chats, projects, goals, tasks, notes, businesses, Wiki pages, and saved quotes. A blank query or unavailable durable storage returns an empty list. With storage ready, a session is required even for an empty query.",
    request: { query: z.object({
      q: str.optional(),
      limit: z.number().optional().describe("Defaults to 30 and is clamped to 1–60."),
    }) },
    responses: {
      200: withHeaders(json("Ranked workspace matches", z.object({
        results: z.array(z.object({
          kind: z.enum(["chat", "project", "goal", "task", "note", "business", "wiki", "quote"]),
          id: str, title: str, snippet: nullableString, href: str, mobileHref: str, updatedAt: timestamp,
          status: nullableString.optional(),
        })),
      })), privateCache),
      401: withHeaders(error("Sign-in required"), privateCache),
      429: withHeaders(rateLimited("More than 60 searches per minute for the viewer"), privateCache),
    },
  });

  add("Places", "get", "/api/places/suggest", "Suggest cities and airports", {
    description: "Requires a Pearl session with a user email. Blank or one-character queries return no results. A built-in list of hubs can provide fallback results if the upstream provider is unavailable or has no matches.",
    request: { query: z.object({
      q: str.optional().describe("City, airport name, or IATA code."),
      name: str.optional().describe("Legacy alias used only when q is absent or empty."),
    }) },
    responses: {
      200: json("Up to eight suggestions", z.object({ places: z.array(z.object({
        iata: str.length(3), name: str, type: z.enum(["city", "airport"]), cityName: nullableString, country: nullableString,
      })).max(8) })),
      401: error("No valid Pearl session with an email"),
      500: json("Place lookup failed", z.object({ places: z.array(z.unknown()).length(0), error: str })),
    },
  });

  const categories = z.enum(["action", "automation", "file", "wiki", "notification", "update"]);
  add("Activity", "get", "/api/activity", "List caller activity", {
    description: "Returns recent activity newest first. If durable storage is unavailable, the response is empty even before a viewer session is evaluated.",
    request: { query: z.object({
      category: z.union([categories, z.literal("all")]).optional().describe("Unknown values are treated as all."),
      limit: z.number().optional().describe("Defaults to 60 and is clamped to 1–150; individual sources are capped separately."),
    }) },
    responses: {
      200: withHeaders(json("Activity items and current storage mode", z.object({
        items: z.array(z.object({
          id: str, category: categories, actor: z.enum(["agent", "user", "system"]),
          status: z.enum(["ok", "pending", "failed", "denied"]), title: str, detail: nullableString, createdAt: timestamp,
          chatId: nullableString.optional(), projectId: nullableString.optional(), goalId: nullableString.optional(),
          wikiPageId: nullableString.optional(), costCents: z.number().nullable().optional(),
        })),
        storageMode: z.enum(["browser", "database"]),
      })), privateCache),
      401: withHeaders(error("Sign-in required"), privateCache),
      429: withHeaders(rateLimited("More than 60 requests per minute for the viewer"), privateCache),
    },
  });
}

function registerIssues(add) {
  const tag = "Issues";
  const path = "/api/issues";
  const date = z.iso.date().nullable();
  const issue = z.object({
    id: str, title: str, description: nullableString, status: z.enum(["open", "resolved"]),
    dueDate: date, reviewDate: date, createdAt: timestamp, updatedAt: timestamp, resolvedAt: timestamp.nullable(),
    areaId: str, areaName: str, projectId: nullableString, goalId: nullableString,
    listId: nullableString, listItemId: nullableString, listOccurrence: date, listName: nullableString,
    completionNote: nullableString, state: z.enum(["active", "dormant", "resolved"]),
  });
  const withDueSoon = issue.extend({ dueSoon: z.boolean().describe("The issue is open and due on or before today (UTC).") });
  const cursor = str.regex(/^[\w-]{1,1024}$/).describe("Opaque paging token from nextCursor.");
  // Only paths are retained from Pearl's generator. Reference the inline
  // area node instead of requiring a separately emitted components schema.
  const child = z.unknown().openapi({
    type: "object",
    $ref: "#/paths/~1api~1issues/get/responses/200/content/application~1json/schema/properties/tree/items",
  });
  const area = z.object({
    id: str, userId: str, name: str, properties: z.record(str, z.unknown()).describe("Stored area properties (arbitrary JSON values)."),
    parentId: nullableString,
    sortIndex: integer, trackedAt: timestamp.nullable(), createdAt: timestamp, children: z.array(child),
  });
  const unauthorized = error("A signed-in viewer and database-backed storage are required");
  add(tag, "get", path, "List issues and the viewer's area tree", {
    description: "The default inbox contains open issues and up to 20 issues resolved in the past seven days, with descriptions omitted as null. Use `all=1` for paginated history with full issue descriptions, sorted by creation time and ID newest first.",
    request: { query: z.object({
      all: oneFlag,
      cursor: cursor.optional().describe("History only. Pass the previous page's nextCursor unchanged."),
      limit: integer.min(1).max(500).optional().describe("History only. Defaults to 200."),
    }) },
    responses: {
      200: json("Issue projections, viewer, selectable areas, and recursive area tree", z.object({
        viewer: z.object({ id: str, name: str, email: str }),
        nextCursor: cursor.nullable().optional().describe("History only; null on the last page."),
        issues: z.array(withDueSoon),
        options: z.array(z.object({ id: str, label: str })),
        tree: z.array(area),
      })),
      400: error("Invalid cursor or limit in history mode"),
      401: unauthorized,
    },
  });
  const issueFields = {
    description: nullableString.optional(),
    projectId: nullableString.optional().describe("Caller-owned project ID; null or an empty string clears the association."),
    goalId: nullableString.optional().describe("Caller-owned goal ID; null or an empty string clears the association."),
    dueDate: z.union([z.iso.date(), z.literal(""), z.null()]).optional(),
    reviewDate: z.union([z.iso.date(), z.literal(""), z.null()]).optional(),
  };
  add(tag, "post", path, "Read or mutate an issue", {
    description: "Use `op` to select an action. Create finds or creates an area by name. Update preserves omitted fields; null or an empty string clears dates and associations. Use the idempotency key for create retries and the previous issue `updatedAt` in epoch milliseconds for guarded writes.",
    request: {
      headers: z.object({
        "Idempotency-Key": str.min(1).max(255).optional().describe("For create only; cannot be blank."),
        "If-Unmodified-Since-Ms": str.regex(/^\d+$/).optional().describe("For update, resolve, reopen, or delete; previous updatedAt in epoch milliseconds."),
      }),
      body: body(z.discriminatedUnion("op", [
        z.object({ op: z.literal("create"), title: str.trim().min(1), areaName: str.trim().min(1), ...issueFields }),
        z.object({ op: z.literal("get"), id }),
        z.object({ op: z.literal("resolve"), id, completionNote: str.optional() }),
        z.object({ op: z.literal("reopen"), id }),
        z.object({ op: z.literal("update"), id, title: str.optional(), ...issueFields }),
        z.object({ op: z.literal("delete"), id }),
      ])),
    },
    responses: {
      200: json("Issue result or deletion receipt; dueSoon is included only by get and an update can return a null issue", z.union([
        z.object({ issue: issue.extend({ dueSoon: withDueSoon.shape.dueSoon.optional() }).nullable() }),
        z.object({ deleted: z.literal(true), id: str }),
      ])),
      400: error("Invalid JSON, operation, input, mutation header, or failed mutation"),
      401: unauthorized,
      404: error("Issue not found"),
      409: json("Issue changed or the issue from an earlier create was deleted", z.object({
        error: str, code: z.literal("conflict"),
      })),
    },
  });
}

export function registerContracts(registry) {
  const add = (tag, method, path, summary, operation) => registry.registerPath({
    method, path, tags: [tag], summary, security: signedIn, ...operation,
  });
  registerArtifacts(add);
  registerAttachmentsAndDirectory(add);
  registerDriveAndFileChat(add);
  registerWiki(add);
  registerDiscovery(add);
  registerIssues(add);
}
