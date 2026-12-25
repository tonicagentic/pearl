import { z } from "zod";
import { CONTRACTOR_1099_THRESHOLD } from "../../lib/business/contractor-readiness.ts";
import { chatCatalog } from "../../lib/json-render/catalog.ts";
import { MAX_QUOTE_LENGTH } from "../../lib/library/quote-text.ts";
import { body, error, id, json, signedIn } from "./schema.mjs";

const str = z.string();
const int = z.number().int();
const textOrNull = str.nullable();
const intOrNull = int.nullable();
const timestamp = z.iso.datetime();
const date = z.iso.date();
const jsonObject = z.record(str, z.unknown());
const jsonValue = z.union([z.null(), z.boolean(), z.number(), str, z.array(z.unknown()), jsonObject]);
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const dayOrNull = date.nullable();
const timestampOrNull = timestamp.nullable();
const params = z.object({ id });
const itemParams = z.object({ id, itemId: id });
const ok = z.object({ ok: z.literal(true) });
const durableAuth = error("Sign-in with database storage configured is required");
const financeAuth = error("No authenticated Pearl session");
const notFound = resource => error(`${resource} not found`);
const envelope = (key, schema) => z.object({ [key]: schema });
const notBlank = str.regex(/\S/);
const trimLimit = (label, max, blank = false) => (blank ? str : notBlank)
  .describe(`${label}: at most ${max.toLocaleString("en-US")} UTF-16 code units after trimming.`);
const idempotency = z.object({
  "Idempotency-Key": notBlank.max(255).optional()
    .describe("Reuse to return the originally created resource on retry."),
});
const version = z.object({
  "If-Unmodified-Since-Ms": str.regex(/^\d+$/).optional()
    .describe("Expected updatedAt in epoch milliseconds, within the JavaScript Date range."),
});
const conflict = description => json(description, z.object({
  error: str,
  code: z.literal("conflict"),
}));
const missingReceipt = conflict("The resource previously created with this key was deleted");
const staleVersion = conflict("The resource changed; reload it before retrying");

function registerDomain(registry, tag, unauthorized = durableAuth) {
  return (method, path, summary, success, { responses, ...operation } = {}) => {
    registry.registerPath({
      method,
      path: `/api${path}`,
      tags: [tag],
      summary,
      security: signedIn,
      ...operation,
      responses: {
        ...(success && { 200: json("Success", success) }),
        401: unauthorized,
        ...responses,
      },
    });
  };
}

const progress = z.enum(["on_track", "ahead", "behind", "at_risk"]);
const goalStatus = z.enum(["active", "done"]);
const chatSummary = z.object({ id: str, title: str, updatedAt: timestamp });
const projectLinked = z.object({ projectId: textOrNull, projectName: textOrNull });
const goal = projectLinked.extend({
  id: str, title: str, status: goalStatus, progressStatus: progress.nullable(),
  targetDate: dayOrNull, notes: textOrNull, createdAt: timestamp, updatedAt: timestamp,
});
const noteBase = projectLinked.extend({
  id: str, goalId: textOrNull, title: str, updatedAt: timestamp,
});
const noteSummary = noteBase.extend({ preview: textOrNull });
const note = noteBase.extend({ markdown: str, createdAt: timestamp });
const update = projectLinked.extend({
  id: str, goalId: textOrNull, goalTitle: textOrNull,
  body: str, progressStatus: progress.nullable(), createdAt: timestamp,
});
const updatedParents = z.array(z.object({ entity: str, before: int, after: int }));
const goalTask = z.object({
  id: str, title: str, description: textOrNull, status: z.enum(["open", "resolved"]),
  dueDate: dayOrNull, reviewDate: dayOrNull, createdAt: timestamp, updatedAt: timestamp,
  resolvedAt: timestampOrNull, areaId: str, areaName: str, projectId: textOrNull, goalId: textOrNull,
  state: z.enum(["active", "dormant", "resolved"]), dueSoon: z.boolean(),
});
const projectInput = textOrNull.optional().describe("An owned project ID; null or a blank value clears the link.");
const goalInput = z.object({
  title: trimLimit("Goal title", 200),
  projectId: projectInput,
  targetDate: str.regex(/^\s*(?:\d{4}-\d{2}-\d{2})?\s*$/).nullish()
    .describe("Calendar date (YYYY-MM-DD), or null or blank to clear it."),
  notes: textOrNull.optional().describe("Truncated to 20,000 UTF-16 code units."),
});
const noteInput = z.object({
  title: trimLimit("Note title", 200, true).optional()
    .describe("At most 200 UTF-16 code units after trimming. A blank or omitted create title uses today's date; a blank patch title resets it to today's date."),
  markdown: str.optional().describe("Truncated to 200,000 UTF-16 code units."),
  projectId: projectInput,
  goalId: textOrNull.optional().describe("An owned goal ID; null or a blank value clears the link."),
});

function registerGoalsNotesUpdates(registry) {
  const goals = registerDomain(registry, "Goals");
  goals("get", "/goals", "List goals", envelope("goals", z.array(goal)));
  goals("get", "/goals/{id}", "Get a goal and its related activity", z.object({
    goal,
    tasks: z.array(goalTask),
    chats: z.array(chatSummary),
    notes: z.array(noteSummary),
    updates: z.array(update),
  }), { request: { params }, responses: { 404: notFound("Goal") } });
  goals("post", "/goals", "Create a goal", envelope("goal", goal), {
    request: { headers: idempotency, body: body(goalInput) },
    responses: { 400: error("Invalid goal or idempotency key"), 409: missingReceipt },
  });
  goals("patch", "/goals/{id}", "Update a goal", envelope("goal", goal), {
    request: { params, headers: version, body: body(goalInput.partial().extend({
      status: str.optional().describe("Use done to complete the goal; any other supplied value sets it to active."),
    }), false) },
    responses: { 400: error("Invalid changes or version header"), 404: notFound("Goal"), 409: staleVersion },
  });
  goals("delete", "/goals/{id}", "Delete a goal", ok, {
    request: { params, headers: version },
    responses: { 400: error("Invalid version header"), 404: notFound("Goal"), 409: staleVersion },
  });
  goals("get", "/goals/{id}/status-summary", "Get a goal's progress overview", z.object({
    progressStatus: progress.nullable(), overview: str.max(320),
  }), {
    description: "Uses recent activity and stored progress. If generation is unavailable, the overview falls back to the latest update. On an unexpected summary failure, returns null progress and an empty overview.",
    request: { params },
    responses: { 404: notFound("Goal") },
  });
  goals("get", "/goals/{id}/updates", "List updates for a goal", envelope("updates", z.array(update)), {
    request: { params }, responses: { 404: notFound("Goal") },
  });
  goals("post", "/goals/{id}/updates", "Post an update for a goal", envelope("update", update.extend({
    parentVersions: updatedParents.optional().describe("Parent updatedAt changes in epoch milliseconds; returned when mutationId is supplied."),
  })), {
    request: { params, body: body(z.object({
      body: trimLimit("Update text", 4_000),
      progressStatus: z.union([progress, z.literal("")]).nullish()
        .describe("Omit, pass null, or pass an empty string to leave stored progress unchanged."),
      mutationId: str.regex(/^[\w:-]{1,128}$/).optional().describe("Reuse for a retry of the same post."),
    })) },
    responses: { 400: error("Invalid update text, progress status, or mutation ID; or the write failed"), 404: notFound("Goal") },
  });

  const notes = registerDomain(registry, "Notes");
  notes("get", "/notes", "List note summaries", envelope("notes", z.array(noteSummary)));
  notes("post", "/notes", "Create a note", envelope("note", note), {
    request: { headers: idempotency, body: body(noteInput, false) },
    responses: { 400: error("Invalid note or idempotency key"), 409: missingReceipt },
  });
  notes("get", "/notes/{id}", "Get a note with its Markdown", envelope("note", note), {
    request: { params }, responses: { 404: notFound("Note") },
  });
  notes("patch", "/notes/{id}", "Update a note", envelope("note", note), {
    request: { params, headers: version, body: body(noteInput, false) },
    responses: { 400: error("Invalid changes or version header"), 404: notFound("Note"), 409: staleVersion },
  });
  notes("delete", "/notes/{id}", "Delete a note", ok, {
    request: { params, headers: version },
    responses: { 400: error("Invalid version header"), 404: notFound("Note"), 409: staleVersion },
  });

  const updates = registerDomain(registry, "Updates");
  updates("get", "/updates", "List recent project and goal updates", envelope("updates", z.array(update)), {
    request: { query: z.object({
      limit: int.optional().describe("Parsed as a base-10 integer and clamped to 1–100. Omitted or unparseable values use 40."),
    }) },
  });
  updates("delete", "/updates/{id}", "Delete an activity update", ok, {
    request: { params }, responses: { 404: notFound("Update") },
  });
}

const cadence = z.enum(["daily", "weekly", "monthly", "quarterly", "yearly"]);
const scheduleFields = {
  weekday: intOrNull,
  monthDay: intOrNull,
  month: intOrNull,
  leadDays: int,
  targetCount: intOrNull,
};
const itemBase = z.object({ id: str, title: str, notes: textOrNull, sortIndex: int });
const listItem = itemBase.extend({ checkedAt: timestampOrNull, createdAt: timestamp });
const taskList = z.object({
  id: str, name: str, projectId: textOrNull, cadence: cadence.nullable(), ...scheduleFields,
  kind: z.enum(["list", "routine", "template"]), areaId: textOrNull,
  createdAt: timestamp, updatedAt: timestamp, items: z.array(listItem),
});
const listInput = z.object({
  name: trimLimit("List name", 120),
  projectId: textOrNull.optional().describe("An owned project ID; null or an empty string clears the link."),
  cadence: z.enum(["daily", "weekly", "monthly", ""]).nullish()
    .describe("Null or an empty string clears the schedule."),
  weekday: intOrNull.optional().describe("For weekly schedules, use 0 (Sunday) through 6 (Saturday)."),
  monthDay: intOrNull.optional().describe("For monthly schedules, use 1–28."),
});
const listItemInput = z.object({
  title: trimLimit("Item title", 200),
  notes: textOrNull.optional().describe("Trimmed and truncated to 4,000 UTF-16 code units."),
  sortIndex: int.optional(),
});

function registerLists(registry) {
  const lists = registerDomain(registry, "Lists");
  const listResult = envelope("list", taskList);
  const itemResult = envelope("item", listItem);
  const missingList = notFound("List");
  const missingItem = notFound("List or item");
  lists("get", "/lists", "List checklists, routines, and templates", envelope("lists", z.array(taskList)));
  lists("post", "/lists", "Create a reusable checklist", listResult, {
    description: "Weekly cadence requires weekday; monthly cadence requires monthDay.",
    request: { body: body(listInput) }, responses: { 400: error("Invalid list name, project, or schedule") },
  });
  lists("get", "/lists/{id}", "Get a checklist and its items", listResult, {
    request: { params }, responses: { 404: missingList },
  });
  lists("patch", "/lists/{id}", "Update checklist settings or cadence", listResult, {
    description: "Weekly and monthly schedules require a valid weekday or monthDay respectively; an existing value can be reused.",
    request: { params, body: body(listInput.partial(), false) },
    responses: { 400: error("Invalid list name, project, or schedule"), 404: missingList },
  });
  lists("delete", "/lists/{id}", "Delete a checklist", ok, {
    request: { params }, responses: { 404: missingList },
  });
  lists("post", "/lists/{id}/items", "Add a checklist item", itemResult, {
    request: { params, body: body(listItemInput) },
    responses: { 400: error("Invalid item or creation failed"), 404: missingList },
  });
  lists("patch", "/lists/{id}/items/{itemId}", "Update or check a checklist item", itemResult, {
    request: { params: itemParams, body: body(listItemInput.partial().extend({
      checked: z.boolean().optional(),
    }).openapi({ minProperties: 1 })) },
    responses: { 400: error("Invalid or empty item changes"), 404: missingItem },
  });
  lists("delete", "/lists/{id}/items/{itemId}", "Delete a checklist item", ok, {
    request: { params: itemParams }, responses: { 400: error("Deletion failed"), 404: missingItem },
  });
  lists("post", "/lists/{id}/reset", "Clear the checked state of all items", listResult, {
    request: { params }, responses: { 400: error("Reset failed"), 404: missingList },
  });
  lists("post", "/lists/{id}/spawn", "Create inbox tasks from a checklist occurrence", z.object({
    created: int.nonnegative(), skipped: int.nonnegative(), issueIds: z.array(str),
    occurrenceDate: str.regex(dayPattern),
  }), {
    request: { params, body: body(z.object({
      occurrenceDate: str.optional().describe("YYYY-MM-DD. Omission or a nonmatching value uses today's date in the list scheduler's time zone."),
    }), false) },
    responses: { 400: error("Could not create tasks for this occurrence"), 404: missingList },
  });
}

function registerRoutines(registry) {
  const routineItem = itemBase.extend({ checkedAt: timestampOrNull, sourceItemId: textOrNull });
  const checklistResult = envelope("items", z.array(routineItem));
  const named = z.object({ id: str, name: str });
  const template = named.extend({ items: z.array(itemBase) });
  const routine = template.extend({
    cadence: cadence.nullable(), ...scheduleFields, scheduleLabel: str, nextDue: dayOrNull,
    openIssueId: textOrNull, openIssueDue: dayOrNull,
    lastDoneAt: timestampOrNull, lastDoneNote: textOrNull, lastDoneOn: dayOrNull,
    recent: z.array(z.object({ id: str, resolvedAt: timestamp, note: textOrNull, occurrence: dayOrNull })),
  });
  const workspace = z.object({
    areas: z.array(named.extend({ sortIndex: int, routines: z.array(routine) })),
    templates: z.array(template),
  });
  const areaName = trimLimit("Area name", 80);
  const name = listInput.shape.name;
  const items = z.array(z.object({
    id: str.optional(), title: trimLimit("Checklist item title", 200, true),
    notes: textOrNull.optional(),
  })).optional().describe("Replaces the saved checklist when provided. Blank titles are skipped.");
  const fields = {
    weekday: intOrNull.optional().describe("Required for weekly schedules: 0 (Sunday) through 6 (Saturday)."),
    monthDay: intOrNull.optional().describe("Required for monthly, quarterly, and yearly schedules: 1–28."),
    month: intOrNull.optional().describe("Required for quarterly and yearly schedules: 1–12."),
    leadDays: int.min(0).max(366).nullish().describe("Null or omitted uses 0 days."),
    targetCount: int.min(1).max(10_000).nullish(),
  };
  const op = (value, shape) => z.object({ op: z.literal(value), ...shape });
  const operations = z.discriminatedUnion("op", [
    op("create-area", { name: areaName.describe("Nonblank, at most 80 UTF-16 code units after trimming, and not Inbox.") }),
    op("rename-area", { id, name: areaName }),
    op("untrack-area", { id }),
    op("save-routine", { id: id.optional(), areaId: id, name, cadence, ...fields, items }),
    op("delete-routine", { id }),
    op("mark-done", { id, note: textOrNull.optional().describe("Trimmed and truncated to 2,000 UTF-16 code units.") }),
    op("save-template", { id: id.optional(), name, items }),
    op("delete-template", { id }),
    op("start-template", { id, areaId: textOrNull.optional(), title: textOrNull.optional() }),
    op("apply-template", { id, issueId: id }),
    op("check-item", { issueId: id, itemId: id, checked: z.boolean().optional().describe("Only true checks the item; false or omitted clears it.") }),
  ]);
  const result = z.union([
    envelope("area", named), ok, envelope("id", str), envelope("issueId", str),
    checklistResult, envelope("item", routineItem),
  ]);
  for (const [path, tag, deprecated] of [
    ["/routines", "Routines", false], ["/responsibilities", "Responsibilities", true],
  ]) {
    const routines = registerDomain(registry, tag);
    routines("get", path, "Get the routines workspace or a task checklist", z.union([workspace, checklistResult]), {
      ...(deprecated && { deprecated: true }),
      description: `${deprecated ? "Legacy alias of /api/routines. " : ""}Without checklist, returns tracked areas, routines, and templates. With a nonempty checklist, returns the specified task's items.`,
      request: { query: z.object({ checklist: str.optional().describe("Task ID to load checklist items instead of the workspace.") }) },
      responses: { 400: error("Task not found or checklist could not be loaded") },
    });
    routines("post", path, "Manage routines, templates, areas, or checklist items", result, {
      ...(deprecated && { deprecated: true }),
      description: `${deprecated ? "Legacy alias of /api/routines. " : ""}Create/rename area returns area; save routine/template returns id; mark done or start template returns issueId; apply template returns items; check item returns item; untrack and delete return ok.`,
      request: { body: body(operations) },
      responses: { 400: error("Invalid JSON, unknown operation, invalid input, or referenced resource not found") },
    });
  }
}

const noCacheHeaders = {
  "Cache-Control": { schema: { type: "string", const: "private, no-store" } },
};
const privateResponse = (response, headers = {}) => ({
  ...response,
  headers: { ...noCacheHeaders, ...headers },
});
const privateError = description => privateResponse(error(description));
const limited = privateResponse(error("Too many requests"), {
  "Retry-After": { schema: { type: "integer" }, description: "Seconds until retry." },
});
const setupOptional = [...signedIn, {}];

function registerQuotesRemindersAttention(registry) {
  const quotes = registerDomain(registry, "Quotes");
  const quote = z.object({
    id: str, text: str, chatId: textOrNull, chatTitle: textOrNull, messageId: textOrNull, createdAt: timestamp,
  });
  const quoteText = trimLimit("Quote text", MAX_QUOTE_LENGTH);
  quotes("get", "/quotes", "List saved quotes", envelope("quotes", z.array(quote)), {
    request: { query: z.object({ chatId: str.optional().describe("Filter by chat ID after trimming; blank lists all quotes.") }) },
  });
  quotes("post", "/quotes", "Save a quote", envelope("quote", quote), {
    description: "A chat link is kept only when the viewer owns that chat. A retry with an existing quote ID returns that quote without overwriting its text.",
    request: { body: body(z.object({
      id: z.uuidv4().optional().describe("Client-assigned ID for idempotent retries."),
      text: quoteText, chatId: textOrNull.optional(), messageId: textOrNull.optional(),
    })) },
    responses: { 400: error("Invalid quote ID or text, or the quote could not be saved") },
  });
  quotes("patch", "/quotes/{id}", "Edit a quote's text", ok, {
    request: { params, body: body(z.object({ text: quoteText })) },
    responses: { 400: error("Invalid quote text"), 401: error("Not signed in"), 404: notFound("Quote") },
  });
  quotes("delete", "/quotes/{id}", "Delete a quote", ok, {
    request: { params: z.object({ id: notBlank.describe("Trimmed quote ID.") }) },
    responses: { 400: error("Missing quote ID"), 404: notFound("Quote") },
  });

  const reminders = registerDomain(registry, "Reminders", privateError("Sign in to view reminders"));
  const reminderItem = z.object({
    id: str, kind: z.enum(["task_due", "task_review", "goal_target"]),
    urgency: z.enum(["overdue", "today", "upcoming"]), title: str, date,
    href: str, mobileHref: str, projectId: textOrNull,
  });
  reminders("get", "/reminders/due", "List due task and goal reminders", null, {
    security: setupOptional,
    description: "Requires sign-in when database storage is available. If Pearl is not ready or database storage is disabled, returns zero counts and no items before checking sign-in.",
    request: { query: z.object({
      windowDays: z.number().optional().describe("Defaults to 7 for missing or nonnumeric input and is clamped to 1–30 days. Active goals use at least 14 days."),
    }) },
    responses: {
      200: privateResponse(json("Reminder counts and items", z.object({
        today: date,
        counts: z.object({ overdue: int.nonnegative(), today: int.nonnegative(), upcoming: int.nonnegative() }),
        items: z.array(reminderItem),
      }))),
      429: limited,
    },
  });

  const attention = registerDomain(registry, "Attention");
  attention("post", "/attention", "Report client attention for push notification gating", ok, {
    description: "Records visibility per viewer, surface, and clientKey. Authentication uses the incoming Next.js request headers.",
    request: { body: body(z.object({
      surface: z.enum(["mobile", "web"]), clientKey: notBlank,
      state: z.enum(["active", "background"]), chatId: textOrNull.optional(), sessionId: textOrNull.optional(),
    })) },
    responses: { 400: error("Invalid JSON, surface, client key, or state; or heartbeat could not be saved") },
  });
}

function registerFeed(registry) {
  const feed = registerDomain(registry, "Feed", privateError("Sign in to access the Feed"));
  const unavailable = privateError("Feed is unavailable");
  const cardMissing = privateError("Card not found");
  const panelErrors = { 404: privateError("Panel not found"), 429: limited, 503: unavailable };
  const cardPatchResult = z.object({
    id: str, status: z.enum(["pending", "snoozed", "running", "done", "dismissed"]),
    scheduledFor: timestampOrNull, chatId: textOrNull, updatedAt: timestamp,
  });
  const card = cardPatchResult.extend({
    status: z.enum(["pending", "snoozed", "running"]),
    source: z.enum(["gmail", "calendar", "finance", "reminder", "agent", "automation"]),
    title: str, summary: textOrNull, ctaLabel: str, prompt: str,
    payloadJson: jsonObject.describe("Source-specific action metadata."),
    expiresAt: timestampOrNull, dedupeKey: str, createdAt: timestamp,
  });
  const panelSpec = chatCatalog.zodSchema();
  const panel = z.object({
    id: str, title: str, subtitle: textOrNull,
    specJson: z.union([panelSpec, z.strictObject({})]).describe("Stored json-render spec, or the empty database default."),
    dataSource: textOrNull, stateJson: jsonValue.describe("JSON state for the panel's rendered components."),
    position: int, chatId: textOrNull, pinned: z.boolean(), createdAt: timestamp, updatedAt: timestamp,
  });
  const panelDetail = panel.extend({ userId: str, archivedAt: timestampOrNull });
  const panelResponse = privateResponse(json("Feed panel", envelope("panel", panelDetail)));

  feed("get", "/feed", "List active Feed cards and panels", null, {
    security: setupOptional,
    description: "Requires sign-in when database storage is available. If Pearl is not ready or database storage is disabled, returns empty arrays before checking sign-in.",
    responses: {
      200: privateResponse(json("Active Feed", z.object({ cards: z.array(card), panels: z.array(panel) }))),
      429: limited,
    },
  });
  feed("patch", "/feed/cards/{id}", "Change a Feed card's status", null, {
    request: { params, body: body(z.object({
      action: z.enum(["snooze", "dismiss", "done", "mark_running", "pending"]),
      snoozeUntil: str.optional().describe("Date or timestamp parsed by JavaScript. Only used for snooze; defaults to four hours from now."),
      chatId: textOrNull.optional(),
    })) },
    responses: {
      200: privateResponse(json("Updated Feed card status", envelope("card", cardPatchResult))),
      400: privateError("Invalid JSON, action, or snooze date"), 404: cardMissing, 429: limited, 503: unavailable,
    },
  });
  feed("get", "/feed/panels/{id}", "Get a nonarchived Feed panel", null, {
    request: { params }, responses: { 200: panelResponse, ...panelErrors },
  });
  feed("patch", "/feed/panels/{id}", "Update or archive a Feed panel", null, {
    description: "When archive is true, the other properties are ignored and the archived panel is returned.",
    request: { params, body: body(z.object({
      title: str.optional(), subtitle: textOrNull.optional(), specJson: panelSpec.optional(),
      stateJson: jsonValue.optional().describe("JSON state for the panel's rendered components. Null leaves the existing state unchanged."),
      position: int.optional(), pinned: z.boolean().optional(), archive: z.boolean().optional(), chatId: textOrNull.optional(),
    })) },
    responses: { 200: panelResponse, 400: privateError("Invalid JSON or Feed panel changes"), ...panelErrors },
  });
  feed("delete", "/feed/panels/{id}", "Delete a Feed panel", null, {
    request: { params },
    responses: { 200: privateResponse(json("Panel deleted", ok)), ...panelErrors },
  });
}

function registerTrips(registry) {
  const trips = registerDomain(registry, "Trips", financeAuth);
  const tripErrors = {
    403: error("Finance access denied (reserved; currently every signed-in viewer can use Finance)"),
    404: notFound("Trip"),
    502: error("Travel search failed"),
    503: error("Duffel search is not configured"),
  };
  const flightSegment = z.object({
    marketingCarrier: str, operatingCarrier: textOrNull, flightNumber: str, origin: str, destination: str,
    departingAt: str.describe("Local supplier timestamp, or an empty string if not supplied."),
    arrivingAt: str.describe("Local supplier timestamp, or an empty string if not supplied."),
    duration: textOrNull,
  });
  const flightSlice = z.object({
    origin: str, destination: str, duration: textOrNull, stops: int, segments: z.array(flightSegment),
  });
  const flight = z.object({
    id: str, totalAmount: z.number(), totalCurrency: str, cabinClass: textOrNull,
    expiresAt: textOrNull, ownerAirline: textOrNull,
    slices: z.array(flightSlice), segments: z.array(flightSegment), summary: str,
    searchedDates: z.array(date), dateLabel: textOrNull,
  });
  const stay = z.object({
    id: str, name: str, amount: z.number(), currency: str, freeCancellation: z.boolean().nullable(),
    rating: z.number().nullable(), accommodationId: textOrNull, checkInDate: date, checkOutDate: date,
    summary: str, locationHint: textOrNull,
  });
  const flexDays = z.number().optional().describe("If omitted, uses the trip's date flexibility setting.");
  trips("post", "/trips/{id}/flights", "Search flight offers for a trip", z.object({
    offers: z.array(flight), flexDays: z.number().nonnegative(), requestCount: int.nonnegative(),
  }), {
    description: "Searches saved trip legs, or uses the trip airports and dates for a round trip when no usable legs exist. Failed supplier searches can produce an empty offer list.",
    request: { params, body: body(z.object({
      flexDays, unitedOnly: z.boolean().optional().describe("Require all segments to use the preferred airline (United by default)."),
    }), false) },
    responses: { 400: error("The trip is missing usable legs or airports and dates"), ...tripErrors },
  });
  trips("post", "/trips/{id}/stays", "Search stays for a trip or itinerary stop", z.object({
    stays: z.array(stay), location: str, flexDays: z.number(), checkIn: date, checkOut: date,
  }), {
    description: "Uses trip dates and destination by default, or consecutive dated legs for a selected multi-city stop. Failed supplier searches can produce an empty stay list.",
    request: { params, body: body(z.object({
      flexDays, stopIndex: int.nonnegative().optional().describe("Zero-based arrival-leg index at a multi-city stop; the next leg sets the check-out date."),
    }), false) },
    responses: { 400: error("Missing trip or leg dates, missing destination, or location could not be found"), ...tripErrors },
  });
}

const businessProfile = z.object({
  name: str, taxClass: str, notes: textOrNull, legalName: textOrNull, dba: textOrNull,
  formationState: textOrNull, formationDate: dayOrNull, lifecycleStatus: str, instructions: textOrNull,
  stateRegistrationNumber: textOrNull, einLast4: textOrNull,
});
const financeRow = z.object({ id: str, userId: str, createdAt: timestamp, updatedAt: timestamp });
const businessEntity = financeRow.extend({
  ...businessProfile.shape, slug: str, isHubPrimary: z.boolean(), fiscalYearEndMonth: intOrNull,
});
const hubItem = z.object({
  id: str, name: str, taxClass: str, formationState: textOrNull,
  checklistPercent: int.min(0).max(100), memberCount: int.nonnegative(), nextObligationDue: dayOrNull,
});
const entityResource = financeRow.extend({ entityId: str });
const hubResource = entityResource.extend({ hubEntityId: str, entityId: textOrNull });
const setupItem = entityResource.extend({
  category: str, key: str, title: str, description: textOrNull, status: str, sortIndex: int,
  completedAt: timestampOrNull, notes: textOrNull,
});
const foreignRegistration = entityResource.extend({
  jurisdiction: str, registrationNumber: textOrNull, registeredAgent: textOrNull, status: str,
  effectiveDate: dayOrNull, notes: textOrNull,
});
const obligation = entityResource.extend({
  jurisdiction: str, kind: str, title: str, description: textOrNull, dueDate: date, recurrence: str,
  recurrenceAnchor: textOrNull, status: str, filedAt: timestampOrNull, notes: textOrNull,
  proofDocumentId: textOrNull, foreignRegistrationId: textOrNull, source: str, linkedIssueId: textOrNull,
  createdAt: timestampOrNull, updatedAt: timestampOrNull,
});
const domain = hubResource.extend({
  hostname: str, registrar: textOrNull, expiresOn: dayOrNull, dnsHost: textOrNull, status: str,
  notes: textOrNull, isPrimary: z.boolean(),
});
const mailbox = hubResource.extend({
  linkedDomainId: textOrNull, address: str, provider: textOrNull, status: str, notes: textOrNull,
});
const contactForm = hubResource.extend({
  name: str, pageUrl: textOrNull, embedUrl: textOrNull, provider: textOrNull, status: str, notes: textOrNull,
});
const complianceAccount = hubResource.extend({
  jurisdiction: textOrNull, kind: str, label: str, portalUrl: textOrNull,
  usernameEnc: textOrNull, passwordEnc: textOrNull, totpNotesEnc: textOrNull, notes: textOrNull,
  hasUsername: z.boolean(), hasPassword: z.boolean(), username: textOrNull, password: textOrNull,
});
const businessDocument = financeRow.extend({
  entityId: textOrNull, title: str, pathname: str, contentType: textOrNull, sensitivity: str, tags: z.array(str),
});
const readiness = z.enum(["ready", "missing_w9", "missing_tin", "under_threshold", "not_eligible"]);
const readinessCounts = z.object(Object.fromEntries(readiness.options.map(status => [status, int.nonnegative()])));
const payee = hubResource.omit({ userId: true }).extend({
  contactId: textOrNull, kind: str, displayName: str, legalName: textOrNull, email: textOrNull,
  tinType: textOrNull, tinLast4: textOrNull, hasTin: z.boolean(), w9Status: str, w9DocumentId: textOrNull,
  onboardingStatus: str, is1099Eligible: z.boolean(), notes: textOrNull,
  ytdPaid: z.number(), paymentCountYtd: int.nonnegative(), readinessStatus: readiness,
  createdAt: timestampOrNull, updatedAt: timestampOrNull,
});
const hub = z.object({
  primary: businessEntity, members: z.array(businessEntity), setupItems: z.array(setupItem),
  foreignRegistrations: z.array(foreignRegistration), obligations: z.array(obligation),
  domains: z.array(domain), mailboxes: z.array(mailbox), contactForms: z.array(contactForm),
  complianceAccounts: z.array(complianceAccount), documents: z.array(businessDocument), payees: z.array(payee),
  contacts: z.array(z.object({ id: str, name: str, kind: str })),
  contractorReadiness: z.object({
    taxYear: int, threshold: z.literal(CONTRACTOR_1099_THRESHOLD), counts: readinessCounts,
  }),
  accounts: z.array(z.object({ id: str, entityId: str, name: str, type: str, balance: str, currency: str })),
  chats: z.array(chatSummary),
});
const profilePatch = businessProfile.partial().extend({
  formationDate: z.union([date, z.literal("")]).nullish().describe("Null or an empty string clears the date."),
});
const resourcePayloads = {
  setup_item: setupItem.pick({ status: true, notes: true }).partial().extend({ id }),
  obligation: obligation.pick({
    id: true, entityId: true, kind: true, title: true, description: true, dueDate: true, recurrence: true,
    jurisdiction: true, status: true, notes: true, proofDocumentId: true, linkedIssueId: true,
  }).partial().describe("When updating by ID, send dueDate; omitted dueDate defaults to today only on creation."),
  foreign_registration: foreignRegistration.pick({
    id: true, entityId: true, jurisdiction: true, registrationNumber: true, registeredAgent: true,
    status: true, effectiveDate: true, notes: true,
  }).partial(),
  domain: domain.omit({ userId: true, hubEntityId: true, createdAt: true, updatedAt: true }).partial(),
  mailbox: mailbox.omit({ userId: true, hubEntityId: true, createdAt: true, updatedAt: true }).partial(),
  contact_form: contactForm.omit({ userId: true, hubEntityId: true, createdAt: true, updatedAt: true }).partial(),
  compliance_account: complianceAccount.omit({
    userId: true, hubEntityId: true, createdAt: true, updatedAt: true,
    hasUsername: true, hasPassword: true, usernameEnc: true, passwordEnc: true,
  }).partial(),
  document: businessDocument.omit({ userId: true, createdAt: true, updatedAt: true }).partial(),
  payee: payee.pick({
    id: true, entityId: true, contactId: true, kind: true, displayName: true, legalName: true,
    email: true, tinType: true, tinLast4: true, w9Status: true, w9DocumentId: true,
    onboardingStatus: true, is1099Eligible: true, notes: true,
  }).extend({ tin: str, clearTin: z.boolean() }).partial(),
};

function registerBusinesses(registry) {
  const businesses = registerDomain(registry, "Businesses", financeAuth);
  const missingHub = notFound("Business hub");
  const upsertFields = z.object({
    profile: profilePatch.optional(),
    member: z.object({
      memberEntityId: id, role: str.optional().describe("Defaults to sister."), notes: textOrNull.optional(),
    }).optional(),
  });
  const resourceNames = Object.keys(resourcePayloads);

  businesses("get", "/businesses", "List business hubs", envelope("hubs", z.array(hubItem)));
  businesses("post", "/businesses", "Create a business hub", null, {
    request: { body: body(profilePatch.extend({
      name: notBlank, taxClass: notBlank,
      formationDate: str.nullish().describe("Calendar date (YYYY-MM-DD) after trimming; blank is unset."),
      ownerId: textOrNull.optional().describe("Creates a stake for this owner entity when nonblank."),
      percent: z.number().optional().describe("Ownership stake percentage. Defaults to 100 if ownerId is supplied."),
    })) },
    responses: {
      201: json("Business hub created", z.object({ createdId: str, hubs: z.array(hubItem) })),
      400: error("Name and tax class are required"),
    },
  });
  businesses("get", "/businesses/{id}", "Get a business hub and its resources", hub, {
    request: { params }, responses: { 404: missingHub },
  });
  businesses("patch", "/businesses/{id}", "Update a business profile, member link, or resource", hub, {
    description: "Supply any combination of profile changes, a member link, and one resource with its payload. The resource and payload are acted on only when both are supplied. Without changes, returns the current hub. Most resource payloads update by ID or create when ID is omitted; setup_item only updates.",
    request: { params, body: body(z.union([
      upsertFields.extend({ resource: z.enum(resourceNames).optional() }).openapi({ not: { required: ["resource", "payload"] } }),
      ...Object.entries(resourcePayloads).map(([resource, payload]) =>
        upsertFields.extend({ resource: z.literal(resource), payload })),
    ]), false) },
    responses: { 400: error("The business resource could not be updated"), 404: missingHub },
  });
  businesses("delete", "/businesses/{id}", "Delete a resource and return its business hub", hub, {
    description: "Deletes the specified resource, not the hub itself. Setup checklist items cannot be deleted here.",
    request: { params, body: body(z.object({
      resource: z.enum(resourceNames.filter(resource => resource !== "setup_item")),
      resourceId: id,
    })) },
    responses: { 400: error("Resource and resource ID are required"), 404: notFound("Resource or business hub") },
  });
}

export function registerContracts(registry) {
  registerBusinesses(registry);
  registerGoalsNotesUpdates(registry);
  registerLists(registry);
  registerRoutines(registry);
  registerQuotesRemindersAttention(registry);
  registerFeed(registry);
  registerTrips(registry);
}
