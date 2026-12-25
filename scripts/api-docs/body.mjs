import { z } from "zod";
import {
  appleCalendarSyncPayloadSchema,
  appleContactsSyncPayloadSchema,
  appleRemindersSyncPayloadSchema,
} from "../../lib/apple-sync/store.ts";
import { MUSCLES } from "../../lib/body/rotation.ts";
import { MEAL_SLOTS } from "../../lib/body/slots.ts";
import { body, error, id, json, signedIn } from "./schema.mjs";

const str = z.string();
const nonBlank = str.regex(/\S/);
const num = z.number();
const int = z.number().int();
const bool = z.boolean();
const date = str.regex(/^\d{4}-\d{2}-\d{2}$/).describe("Date in YYYY-MM-DD form.");
const timestamp = z.iso.datetime();
const weekday = int.min(0).max(6).describe("Sunday = 0, Saturday = 6.");
const byDate = z.object({ date });
const byId = description => z.object({ id: id.describe(description) });
const ok = z.object({ ok: z.literal(true) });
const envelope = (key, schema) => z.object({ [key]: schema });
const slot = z.enum(MEAL_SLOTS);
const nullableSlotInput = z.union([slot, z.literal("")]).nullish();
const muscle = z.enum(MUSCLES);

// Body's hand-written parser accepts numeric strings (via Number), with a
// field-specific fallback for missing, null, empty or non-numeric inputs.
const numeric = z.union([num, str.describe("A numeric string parsed with Number.")]);
const integerInput = z.union([int, str.describe("A string parsed as an integer-valued number.")]);
const numericDefault = (fallback, schema = numeric) => schema.nullable().default(fallback);
const weekdayInput = z.union([weekday, str.describe("A numeric string representing a weekday from 0 to 6.")]).nullable().default(0);
const bodyStorageAuth = "Uses a Pearl session, not a provider credential. Password-only installs instead use their signed password session cookie (`eve_chat_session`) or its bearer form; local development can supply a viewer without credentials.";

const macros = z.object({ calories: num, proteinG: num, carbsG: num, fatG: num });
const macroInputs = (calories = 0, proteinG = 0, carbsG = 0, fatG = 0) => ({
  calories: numericDefault(calories),
  proteinG: numericDefault(proteinG),
  carbsG: numericDefault(carbsG),
  fatG: numericDefault(fatG),
});
const targets = macros.extend({ trainingDays: z.array(weekday) });
const food = macros.extend({
  id, name: str, servingLabel: str, slot: slot.nullable(), barcode: str.nullable(),
});
const foodWriteFields = {
  servingLabel: str.nullish(),
  slot: nullableSlotInput.describe("Use a meal slot, or null or empty string to clear it."),
  barcode: str.nullish().describe("Non-digits are stripped. Supply 8–14 digits, null, or an empty string."),
};
const barcode = nonBlank.describe("Barcode; non-digits are stripped and at least one digit must remain.");
const barcodeLookupFields = macros.extend({
  barcode: str, name: str, servingLabel: str,
  calories: num.nullable(), proteinG: num.nullable(), carbsG: num.nullable(), fatG: num.nullable(),
});
const barcodeLookup = z.union([
  z.object({ food, lookup: z.null(), existing: z.literal(true) }),
  z.object({
    food: z.null(),
    lookup: z.discriminatedUnion("source", [
      barcodeLookupFields.extend({ source: z.literal("openfoodfacts"), found: z.literal(true) }),
      barcodeLookupFields.extend({
        source: z.literal("not_found"), found: z.literal(false),
        name: z.literal(""), servingLabel: z.literal("1 serving"),
        calories: z.null(), proteinG: z.null(), carbsG: z.null(), fatG: z.null(),
      }),
    ]),
    existing: z.literal(false),
  }),
]);
const estimate = z.object({
  name: str, servingLabel: str, notes: str, suggestedSlot: slot.nullable(),
  calories: num.nonnegative(), proteinG: num.nonnegative(),
  carbsG: num.nonnegative(), fatG: num.nonnegative(),
});
const exercise = z.object({ id, name: str, muscleGroup: str.nullable() });
const weighIn = z.object({ id, date, weightLbs: num, notes: str.nullable() });
const plannedItem = macros.extend({ id, foodId: id, name: str, servings: num });
const mealItem = plannedItem.extend({ foodId: id.nullable() });
const mealLog = z.object({
  id, date, slot, notes: str.nullable(), items: z.array(mealItem), totals: macros,
});
const mealItemInput = z.object({ foodId: id, servings: numericDefault(1) });
const mealPlan = z.object({
  id, name: str,
  meals: z.array(z.object({ id, weekday, slot, items: z.array(plannedItem) })),
});
const programDay = z.object({
  id, weekday, name: str.nullable(),
  exercises: z.array(z.object({
    id, exerciseId: id, name: str, muscleGroup: str.nullable(), sortOrder: int,
    plannedSets: int, plannedReps: int, targetWeight: num.nullable(),
  })),
});
const program = z.object({ id, name: str, days: z.array(programDay) });
const workoutSession = z.object({
  id, date, programDayId: id.nullable(), notes: str.nullable(),
  sets: z.array(z.object({
    id, exerciseId: id, exerciseName: str, setNumber: int,
    weight: num.nullable(), reps: int.nullable(), completed: bool,
  })),
}).nullable();
const assignment = z.object({
  isTrainingDay: bool, muscles: z.array(muscle), stepIndex: int,
  completedToday: bool, missingMuscles: z.array(muscle),
});
const rotation = z.object({
  steps: z.array(z.object({ id, sortOrder: int, muscles: z.array(muscle) })),
  nextIndex: int, completedOn: date.nullable(), missingMuscles: z.array(muscle),
});
const day = z.object({
  date, weekday, targets, meals: z.array(mealLog), totals: macros, remaining: macros,
  isTrainingDay: bool, latestWeighIn: weighIn.nullable(), session: workoutSession,
  programDay: programDay.extend({ programId: id, programName: str }).nullable(),
  rotation: assignment,
});
const suggestedItem = macros.extend({ foodId: id, name: str, servings: num });
const suggestion = z.object({
  slots: z.array(z.object({ slot, items: z.array(suggestedItem), totals: macros })),
  totals: macros, remainingAfter: macros,
  emptyCategories: z.array(slot), skippedLoggedSlots: z.array(slot),
});

function registerBody(registry) {
  function add(method, path, summary, response, {
    description, input, params, query, invalid, missing, failure, extra,
  } = {}) {
    registry.registerPath({
      method, path: `/api/body${path}`, tags: ["Body"], summary,
      description: [description, bodyStorageAuth].filter(Boolean).join("\n\n"),
      security: signedIn,
      ...(input || params || query ? { request: {
        ...(input && { body: body(input) }), ...(params && { params }), ...(query && { query }),
      } } : {}),
      responses: {
        200: json("Success", response),
        ...(invalid && { 400: error(invalid) }),
        401: error("Pearl viewer unavailable"),
        ...(missing && { 404: error(missing) }),
        500: error(failure ?? (input ? "Storage or processing failure, including malformed JSON" : "Storage or processing failure")),
        ...extra,
      },
    });
  }

  add("get", "/days/{date}", "Get a Body day summary", day, {
    params: byDate, invalid: "Invalid date",
    description: "Includes the latest weigh-in across all dates. Remaining macros can be negative.",
  });
  add("post", "/days/{date}/meal-suggestion", "Suggest meals for a Body day", envelope("suggestion", suggestion), {
    params: byDate, invalid: "Invalid date",
    description: "Uses categorized foods in the caller's library and skips slots already logged on that date. Does not log meals.",
  });
  add("get", "/exercises", "List exercises", envelope("exercises", z.array(exercise)));
  add("post", "/exercises", "Create an exercise", envelope("exercise", exercise), {
    input: z.object({ name: nonBlank, muscleGroup: str.nullish() }), invalid: "Exercise name is required",
  });
  add("get", "/foods", "List saved foods", envelope("foods", z.array(food)));
  add("post", "/foods", "Create a saved food", envelope("food", food), {
    input: z.object({ name: nonBlank, ...foodWriteFields, ...macroInputs() }),
    invalid: "Food name is required, or slot or barcode is invalid",
    description: "Macros are per serving. A blank or omitted serving label becomes `1 serving`. A nonempty barcode made entirely of non-digits normalizes to an empty barcode on create.",
  });
  add("delete", "/foods/{id}", "Delete a saved food", ok, {
    params: byId("Saved food ID."), missing: "Saved food not found",
    description: "Logged meal items retain their snapshotted name and macros after the corresponding food is deleted.",
  });
  add("patch", "/foods/{id}", "Update a saved food", envelope("food", food), {
    params: byId("Saved food ID."), missing: "Saved food not found", invalid: "Invalid meal slot or barcode",
    input: z.object({
      ...foodWriteFields, name: str.nullish(),
      calories: numeric.nullish(), proteinG: numeric.nullish(), carbsG: numeric.nullish(), fatG: numeric.nullish(),
    }),
    description: "Omitted fields are left unchanged. Null also leaves name, serving label and macros unchanged; null or empty string clears the slot or barcode.",
  });
  add("post", "/foods/barcode-lookup", "Look up barcode nutrition", barcodeLookup, {
    input: z.object({ code: barcode }), invalid: "Missing barcode or invalid UPC/EAN for external lookup",
    failure: "Lookup or storage failure, including malformed JSON or a failed Open Food Facts HTTP response",
    description: "Looks in saved foods first, then queries Open Food Facts for an 8–14 digit UPC/EAN. A provider result with no product is an HTTP 200 result; a failed provider HTTP response is an error. This does not save a new food.",
  });
  add("get", "/foods/by-barcode", "Find a saved food by barcode", envelope("food", food.nullable()), {
    query: z.object({ code: barcode }), invalid: "Barcode is missing or contains no digits",
    description: "Only searches the caller's library. A miss returns `food: null`.",
  });
  add("post", "/foods/estimate", "Estimate nutrition for one serving", envelope("estimate", estimate), {
    input: z.object({ name: nonBlank, slot: nullableSlotInput }), invalid: "Food name is required or slot is invalid",
    missing: "No nutrition estimate returned",
    description: "Requires a non-guest Pearl viewer and, in database mode, billing access. This does not save a food.",
    extra: {
      402: json("Billing access blocked", z.object({
        error: z.literal("Billing required."),
        reason: z.enum(["unpaid", "payment_failed", "cap_reached", "trial_cap_reached", "guest_limit_reached", "billing_misconfigured"]),
      })),
      403: error("Anonymous guest must sign in"),
      429: {
        ...error("More than 20 estimate requests for the viewer in the current 60-second window"),
        headers: { "Retry-After": { description: "Seconds until the next window.", schema: { type: "integer", minimum: 1, maximum: 60 } } },
      },
    },
  });
  add("get", "/foods/recent", "List recently logged foods", envelope("foods", z.array(food).max(40)), {
    query: z.object({
      limit: str.optional().describe("Numeric string; defaults to 12, is floored, then bounded to 1–40 (a floored zero falls back to 12)."),
    }),
    description: "Returns distinct saved foods in recency order from up to 200 log items dated on or after the UTC date 14 days ago. Deleted foods and unlinked log items are skipped.",
  });
  add("post", "/meal-logs", "Create a meal log", envelope("mealLog", mealLog), {
    input: byDate.extend({ slot, notes: str.nullish(), items: z.array(mealItemInput).nullish() }),
    invalid: "Invalid date, meal slot, or food",
    description: "Items snapshot the saved food name and macros at the requested servings. Repeating the request can create another log.",
  });
  add("delete", "/meal-logs/{id}", "Delete a meal log", ok, {
    params: byId("Meal log ID."), missing: "Meal log not found",
    description: "Also removes the log's items.",
  });
  add("post", "/meal-logs/{id}", "Add an item to a meal log", envelope("item", mealItem), {
    params: byId("Meal log ID."), input: mealItemInput,
    invalid: "Missing or invalid food ID", missing: "Meal log not found",
    description: "Returns the added item, not the full meal log. Repeating the request adds another item.",
  });
  add("post", "/meal-logs/from-plan", "Log the planned meal for a date and slot", envelope("mealLog", mealLog), {
    input: byDate.extend({ slot }), invalid: "Invalid date, slot, or food",
    missing: "No active meal plan or no planned meal for that slot",
    description: "Uses the active plan's weekday and meal slot to create a new meal log; repeating the request can create another log.",
  });
  add("delete", "/meal-logs/items/{id}", "Delete a meal log item", ok, {
    params: byId("Meal log item ID."), missing: "Meal log item not found",
  });
  add("get", "/meal-plan", "Get the active meal plan", envelope("plan", mealPlan.nullable()));
  add("put", "/meal-plan", "Replace the active meal plan", envelope("plan", mealPlan), {
    input: z.object({
      name: str.nullish().describe("Blank or absent defaults to Weekly plan."),
      meals: z.array(z.object({ weekday: weekdayInput, slot, items: z.array(mealItemInput).nullish() })).nullish(),
    }),
    invalid: "Invalid weekday or meal slot",
    description: "Deactivates the previous plan and creates a new one; omitting meals creates an empty plan. Each weekday and slot pair may appear at most once.",
  });
  add("get", "/program", "Get the active training program", envelope("program", program.nullable()));
  add("put", "/program", "Replace the active training program", envelope("program", program), {
    input: z.object({
      name: str.nullish().describe("Blank or absent defaults to Training program."),
      days: z.array(z.object({
        weekday: weekdayInput, name: str.nullish(),
        exercises: z.array(z.object({
          exerciseId: id, sortOrder: integerInput.nullish().describe("Defaults to the exercise's zero-based position."),
          plannedSets: numericDefault(3, integerInput), plannedReps: numericDefault(8, integerInput),
          targetWeight: numeric.nullish(),
        })).nullish(),
      })).nullish(),
    }),
    invalid: "Invalid weekday",
    description: "Deactivates the previous program and creates a new one. Omitting days creates an empty program. Each weekday may appear at most once.",
  });
  add("get", "/rotation", "Get the muscle rotation queue", rotation, {
    description: "Seeds the default queue if none is configured.",
  });
  add("put", "/rotation", "Replace the muscle rotation steps", rotation, {
    input: z.object({ steps: z.array(z.object({ muscles: z.array(muscle).min(1) })).min(1) }),
    invalid: "Steps must be a non-empty array",
    failure: "A step has no recognized muscles, JSON is malformed, or storage failed",
    description: "Unrecognized muscles are ignored and duplicates removed per step. The pointer is reduced modulo the new step count.",
  });
  add("post", "/rotation/complete", "Complete a muscle rotation step", z.object({ advanced: bool, assignment, rotation }), {
    input: byDate, invalid: "Invalid date",
    description: "Does not advance again if the stored completion is already for this date. The assignment reflects the current training schedule.",
  });
  add("post", "/rotation/undo", "Undo muscle rotation completion", z.object({ undone: bool, assignment, rotation }), {
    input: byDate, invalid: "Invalid date",
    description: "Only rolls back when the supplied date matches the stored completion. Otherwise returns `undone: false`.",
  });
  add("post", "/sessions", "Create a workout session", workoutSession, {
    input: byDate.extend({ fromProgram: bool.default(true), notes: str.nullish() }), invalid: "Invalid date",
    description: "Unless `fromProgram` is false, seeds sets from the active program for that weekday if available. Returns the session for the date without an envelope.",
  });
  add("post", "/sessions/{id}/sets", "Add or replace a workout set", workoutSession, {
    params: byId("Workout session ID."),
    input: z.object({
      id: str.nullish().describe("Existing set ID to update; omit or pass an empty value to insert."),
      exerciseId: id, setNumber: numericDefault(1, integerInput),
      weight: numeric.nullish(), reps: integerInput.nullish(), completed: bool.default(false),
    }),
    invalid: "Exercise ID is required", missing: "Session or existing set not found",
    description: "Without a set ID this inserts a new set; with a set ID it replaces its fields. Returns the session for the supplied session's date, not just the set.",
  });
  add("patch", "/sessions/sets/{id}", "Update workout set measurements", workoutSession, {
    params: byId("Workout set ID."),
    input: z.object({ weight: numeric.nullish(), reps: integerInput.nullish(), completed: bool.optional() }),
    missing: "Workout set not found",
    description: "Omitted fields are unchanged. Null clears weight or reps; only JSON true marks a supplied completed field as true. Returns the parent session for its date.",
  });
  add("get", "/targets", "Get daily nutrition targets and training days", targets, {
    description: "Returns default targets and no training days if the caller has not saved targets.",
  });
  add("put", "/targets", "Replace nutrition targets and training days", targets, {
    input: z.object({
      ...macroInputs(2000, 150, 200, 65),
      trainingDays: z.union([z.array(weekday), str.describe("JSON-encoded array of weekdays.")]).nullish(),
    }),
    description: "The stored weekday array is sorted and deduplicated; invalid weekdays are discarded. Absent training days become an empty array.",
  });
  add("get", "/weigh-ins", "List the latest weigh-ins", envelope("weighIns", z.array(weighIn).max(60)), {
    description: "Returns up to 60 entries in descending date order.",
  });
  add("post", "/weigh-ins", "Record or replace a weigh-in for a date", envelope("weighIn", weighIn), {
    input: byDate.extend({ weightLbs: numericDefault(0), notes: str.nullish() }),
    invalid: "Invalid date",
    description: "Updates an existing weigh-in for that date when present; omitted notes become null.",
  });
}

const actionBase = z.object({ id, createdAt: timestamp });
const calendarAction = actionBase.extend({
  kind: z.literal("create_calendar_event"),
  payload: z.object({
    title: str, startAt: str, endAt: str, allDay: bool,
    location: str.nullable(), notes: str.nullable(), calendarId: str.nullable(),
  }),
});
const createReminderAction = actionBase.extend({
  kind: z.literal("create_reminder"),
  payload: z.object({
    title: str, notes: str.nullable(), dueAt: str.nullable(),
    listId: str.nullable(), listTitle: str.nullable(),
  }),
});
const completeReminderAction = actionBase.extend({
  kind: z.literal("complete_reminder"),
  payload: z.object({ reminderId: str, completed: bool }),
});
const reminderAction = z.discriminatedUnion("kind", [createReminderAction, completeReminderAction]);
const deviceAction = z.discriminatedUnion("kind", [calendarAction, createReminderAction, completeReminderAction]);
const sourceStatus = kind => z.object({
  kind: z.literal(kind), enabled: bool, lastSyncedAt: timestamp.nullable(),
  lastSyncedDevice: z.object({ deviceId: str.nullable(), deviceName: str.nullable() }),
  selectedSourceIds: z.array(str), itemCount: int.nonnegative(),
});
const syncResult = z.object({ synced: int.nonnegative(), lastSyncedAt: timestamp });
const withPrivateCache = response => ({
  ...response,
  headers: { "Cache-Control": { schema: { type: "string", const: "private, no-store" } } },
});
const syncAuth = "Requires a Pearl session and database-backed storage. Device metadata identifies the last sync for display; it is not an Apple credential, a device authorization grant, or a retry key.";
const actionDelivery = "Pending actions are per account, not per device. Fetching does not claim them; the iOS client executes them on-device and acknowledges the result. Unacknowledged writes can be redelivered and create actions may execute twice if the acknowledgement is lost.";

function registerAppleSync(registry) {
  function add(method, path, summary, description, response, { input, params, invalid, missing } = {}) {
    registry.registerPath({
      method, path: `/api/apple-sync${path}`, tags: ["Apple Sync"], summary,
      description: `${description}\n\n${syncAuth}`, security: signedIn,
      ...(input || params ? { request: {
        ...(input && { body: body(input) }), ...(params && { params }),
      } } : {}),
      responses: {
        200: withPrivateCache(json("Success", response)),
        ...(invalid && { 400: withPrivateCache(error(invalid)) }),
        401: withPrivateCache(error("No Pearl viewer or database-backed storage is unavailable")),
        ...(missing && { 404: withPrivateCache(error(missing)) }),
        500: { description: "Unhandled storage or processing failure; no stable JSON error envelope." },
      },
    });
  }

  const sources = [
    ["calendar", "Calendar", appleCalendarSyncPayloadSchema, calendarAction,
      "Events with unparseable start timestamps are skipped; invalid end timestamps fall back to the start."],
    ["reminders", "Reminders", appleRemindersSyncPayloadSchema, reminderAction,
      "An unparseable due date is stored as null."],
    ["contacts", "Contacts", appleContactsSyncPayloadSchema, null, ""],
  ];
  for (const [kind, name, input, action, parsing] of sources) {
    add("post", `/${kind}`, `Replace the Apple ${name} snapshot`, [
      "Replaces this account's entire saved snapshot for the source, not a per-device subset or an incremental patch. The last occurrence of an external ID wins. An empty array clears the snapshot but still leaves the source enabled. A successful retry replaces it again with a fresh timestamp.",
      parsing,
      action && `Returns up to 50 oldest pending ${name} actions. ${actionDelivery} After acknowledged writes, the iOS client can submit one follow-up snapshot.`,
    ].filter(Boolean).join(" "), action
      ? syncResult.extend({ pendingActions: z.array(action).max(50) })
      : syncResult, { input, invalid: `Invalid Apple ${name} sync payload` });
    add("delete", `/${kind}`, `Disconnect Apple ${name} sync`,
      `Clears the server snapshot and resets this source's sync state for the caller.${action ? " Deletes pending actions for this source; it does not undo actions already applied on-device." : ""} Does not revoke permissions or remove records on the device.`, ok);
  }
  add("get", "/status", "Read Apple sync status and pending actions",
    `Returns all three source states and up to 50 oldest pending actions across sources. A never-synced source is disabled with a null last-sync time, null device fields, an empty selection and a zero count. ${actionDelivery}`,
    z.object({
      sources: z.object({
        calendar: sourceStatus("calendar"), reminders: sourceStatus("reminders"), contacts: sourceStatus("contacts"),
      }),
      pendingActions: z.array(deviceAction).max(50),
    }));
  add("post", "/actions/{id}/ack", "Acknowledge an Apple device action",
    "Records an outcome for the caller's action; both applied and failed stop pending delivery. A repeated acknowledgement can update the stored outcome again. Acknowledging does not itself execute or undo an Apple write.",
    ok, {
      params: z.object({ id: nonBlank.describe("Queued action ID; surrounding whitespace is trimmed.") }),
      input: z.object({ status: z.enum(["applied", "failed"]), error: str.max(1000).nullish() }),
      invalid: "Missing action ID or invalid acknowledgement payload", missing: "Action not found for the caller",
    });
}

const watchState = z.enum(["starting", "queued", "building", "ready", "error", "canceled"]);
const watchFields = z.object({ state: watchState, title: str, target: str });
const watchDetails = {
  url: str.nullable(), dashboardUrl: str, projectId: str.nullable(),
  error: str.optional(),
};
const vercelSnapshot = z.union([
  watchFields.extend({
    provider: z.literal("vercel"), ...watchDetails,
    deploymentId: str, teamId: str.nullable(), logs: z.array(str).max(40).optional(),
  }),
  watchFields.extend({
    provider: z.literal("vercel"), state: z.literal("error"),
    deploymentId: str.optional(), projectId: str.nullable(), teamId: str.nullable(), error: str,
  }),
]);
const easSnapshot = z.union([
  watchFields.extend({ provider: z.literal("eas"), ...watchDetails, buildId: str, logs: z.array(str).max(1).optional() }),
  watchFields.extend({
    provider: z.literal("eas"), state: z.literal("error"), target: z.literal("eas"), buildId: str, error: str,
  }),
]);
const logsFlag = str.optional().describe('Only the value "1" requests logs.');

function registerWatch(registry) {
  function add(path, summary, description, response, query, invalid, failure) {
    registry.registerPath({
      method: "get", path: `/api/watch${path}`, tags: ["Watch"], summary, security: signedIn,
      description: `${description}\n\n${bodyStorageAuth} Pearl resolves the caller's provider connection server-side; do not send provider OAuth tokens to this endpoint.`,
      request: { query },
      responses: {
        200: json("Watch snapshot; inspect state for upstream or build errors", response),
        400: error(invalid),
        401: error("Pearl viewer unavailable"),
        502: error(failure),
      },
    });
  }
  add("/eas", "Watch an Expo EAS build",
    "Polls the caller's Expo connection for the build. Missing or rejected Expo authorization, upstream HTTP errors, and a missing build are reported as `state: error` in HTTP 200. With `logs=1`, terminal build results can include the scrubbed build error as a one-line log (or an empty list); no full build logs are fetched.",
    easSnapshot, z.object({ buildId: nonBlank, logs: logsFlag }),
    "Build ID is required", "Expo lookup failed with a thrown error, such as a transport or decoding error");
  add("/vercel", "Watch a Vercel deployment",
    "Supply either `deploymentId` or `url`; a nonblank ID takes precedence. Upstream non-success HTTP responses are reported as `state: error` in HTTP 200. Logs are best effort when requested and may also be fetched for failed deployments.",
    vercelSnapshot, z.object({
      deploymentId: str.optional().describe("Deployment ID, preferred over url when nonblank."),
      url: str.optional().describe("Deployment hostname or URL."),
      projectId: str.optional().describe("Project identifier echoed in the snapshot; does not select the deployment."),
      teamId: str.optional().describe("Vercel team scope for the upstream request."),
      target: str.optional().describe("Deployment label or fallback, normally production or preview."),
      logs: logsFlag,
    }), "Deployment ID or URL is required",
    "Vercel connection unavailable or lookup failed with a thrown error");
}

export function registerContracts(registry) {
  registerBody(registry);
  registerAppleSync(registry);
  registerWatch(registry);
}
