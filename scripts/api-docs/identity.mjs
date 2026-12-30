import { z } from "zod";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "../../lib/auth/password-policy.ts";
import {
  ONBOARDING_FOCUS_OPTIONS,
  ONBOARDING_STATUSES,
  ONBOARDING_STEPS,
  ONBOARDING_UPGRADE_OUTCOMES,
  ONBOARDING_VERSION,
} from "../../lib/onboarding/catalog.ts";
import { characterSchema } from "../../lib/pearl-character/config.ts";
import {
  MAX_PROFILE_FIELD_LENGTH,
  MAX_PROFILE_NOTES_LENGTH,
  PROFILE_FIELDS,
} from "../../lib/profile/validation.ts";
import { WORK_MODES } from "../../lib/work-mode.ts";
import { body, error, json, publicAccess, signedIn } from "./schema.mjs";

const ok = z.object({ ok: z.literal(true) });
const privateCache = { schema: { type: "string", const: "private, no-store" } };
const privateResponse = (response) => ({
  ...response,
  headers: { ...response.headers, "Cache-Control": privateCache },
});
const retryAfter = (description) => ({
  ...error(description),
  headers: {
    "Retry-After": {
      required: true,
      description: "Seconds until the next rate-limit window.",
      schema: { type: "integer", minimum: 1 },
    },
  },
});
const withSessionCookies = (description, cookies) => ({
  ...json(description, ok),
  headers: {
    "Set-Cookie": {
      required: true,
      description: cookies,
      schema: { type: "string" },
    },
  },
});
const sameOrigin = z.string().describe(
  "Origin must match the public request host and, when provided by the proxy, the forwarded scheme.",
);
const fallbackViewer = "In shared-password mode, send the eve_chat_session cookie or its value as a bearer token. In local-dev auth mode, the server supplies a viewer without credentials.";

const providerSummary = z.object({
  hasPassword: z.boolean(),
  providers: z.array(z.object({
    id: z.string(),
    providerId: z.string(),
    accountId: z.string(),
    createdAt: z.iso.datetime(),
  })),
  configured: z.object({ google: z.boolean(), apple: z.boolean() }),
});
const providerUpdate = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("set-password"),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH).meta({
      format: "password",
      writeOnly: true,
      description: "Length is counted in UTF-16 code units. Whitespace is not trimmed.",
    }),
  }),
  z.object({
    op: z.literal("unlink"),
    providerId: z.string().trim().min(1).meta({
      not: { const: "credential" },
      description: "Linked OAuth provider ID, trimmed. The credential provider cannot be unlinked.",
    }),
    accountId: z.string().optional().describe("Linked account ID. Omit or leave blank to unlink all accounts for the specified provider."),
  }),
]);

const viewerIdentity = z.object({ id: z.string(), name: z.string(), email: z.string() });
const bootstrapViewer = viewerIdentity.extend({
  image: z.string().nullable(),
  isAnonymous: z.boolean().optional().describe("Present for Better Auth viewers, including guest accounts."),
});
const setupStatus = z.object({
  appReady: z.boolean(),
  authMode: z.enum(["email", "local-dev", "password", "unconfigured", "vercel"]),
  authReady: z.boolean(),
  connectionsAvailable: z.boolean(),
  databaseConfigured: z.boolean(),
  databaseReady: z.boolean(),
  databaseSchemaReady: z.boolean(),
  missing: z.array(z.string()),
  rateLimitReady: z.boolean(),
  storageMode: z.enum(["browser", "database"]),
});
const nullableDateTime = z.iso.datetime().nullable();
const nullableText = z.string().nullable();
// The list query always emits these fields, even where older client DTOs allow omission.
const bootstrapChat = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.iso.datetime(),
  lastReadAt: nullableDateTime,
  projectId: nullableText,
  remoteAgentId: nullableText,
  builtinSpecialistKey: nullableText,
  workMode: z.enum(WORK_MODES.map(({ key }) => key)),
  waitingForInput: z.boolean(),
  presence: z.enum(["working", "waiting", "unread", "idle"]),
  mode: z.literal("quick"),
  lastMessagePreview: nullableText,
  isAutomation: z.boolean(),
});

const profileFields = (mapField) => Object.fromEntries(
  PROFILE_FIELDS.map((field) => [field, mapField(field)]),
);
const profileDto = z.object({
  ...profileFields((field) => field === "birthdate" ? z.iso.date().nullable() : nullableText),
  ageYears: z.number().int().nonnegative().nullable(),
  updatedAt: nullableDateTime,
});
const longProfileFields = new Set(["measurements", "healthNotes", "planPreferences"]);
const profileFieldsInput = z.object(profileFields((field) => {
  const limit = longProfileFields.has(field) ? MAX_PROFILE_NOTES_LENGTH : MAX_PROFILE_FIELD_LENGTH;
  const description = field === "birthdate"
    ? "Valid YYYY-MM-DD date, not in the future. Surrounding whitespace is trimmed. Null or blank clears it."
    : `Trimmed before saving. Maximum ${limit} UTF-16 code units after trimming. Null or blank clears it.`;
  return nullableText.optional().describe(description);
}));
const profileUpdate = profileFieldsInput.extend({
  expected: profileFieldsInput.optional().describe(
    "Previously read values for every field being changed. A missing or mismatched baseline for a changed field causes a 409.",
  ),
}).meta({ anyOf: PROFILE_FIELDS.map((field) => ({ required: [field] })) });

const focusIds = z.array(z.enum(ONBOARDING_FOCUS_OPTIONS.map(({ id }) => id)));
const upgradeOutcome = z.enum(ONBOARDING_UPGRADE_OUTCOMES);
const onboardingFields = z.object({
  status: z.enum(ONBOARDING_STATUSES),
  currentStep: z.enum(ONBOARDING_STEPS),
  tourCompleted: z.boolean(),
  upgradeOutcome: upgradeOutcome.nullable(),
});
const onboardingState = onboardingFields.extend({
  // Migrated completed rows may have a null upgradeOutcome until written again.
  focusIds,
  version: z.number().int(),
  completedAt: nullableDateTime,
  skippedAt: nullableDateTime,
  updatedAt: nullableDateTime,
});
const onboardingUpdate = onboardingFields.extend({
  focusIds: focusIds.max(ONBOARDING_FOCUS_OPTIONS.length).meta({ uniqueItems: true })
    .nullable().optional().describe("Ordered unique choices. Omitted or null is stored as an empty list."),
}).meta({
  allOf: [
    { if: { properties: { status: { const: "pending" } } }, then: { properties: { upgradeOutcome: { type: "null" } } } },
    { if: { properties: { status: { const: "completed" } } }, then: { properties: { upgradeOutcome: { type: "string" } } } },
  ],
});
const onboardingResponse = (description) => privateResponse(json(
  description, z.object({ onboarding: onboardingState }),
));

export function registerContracts(registry) {
  registry.registerPath({
    method: "delete",
    path: "/api/account",
    summary: "Delete the current Pearl account",
    description: "Requires a viewer in email or Vercel auth mode. Deletes the user and cascades owned records, including Better Auth sessions; external grant cleanup is best effort. The handler does not clear client-side session cookies or stored credentials.",
    security: signedIn,
    request: { headers: z.object({
      Origin: z.string().optional().describe("If sent, must match the request URL's origin."),
    }) },
    responses: {
      200: privateResponse(json("Account deleted", ok)),
      401: privateResponse(error("Sign-in required")),
      403: privateResponse(error("Origin not allowed, or current auth mode does not support account deletion")),
      429: privateResponse(retryAfter("Account deletion rate limit reached")),
      502: privateResponse(error("Could not complete account deletion")),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/account/data-storage",
    summary: "Get database location and encryption details",
    description: `Requires a resolved viewer. The database location is deployment metadata; the database hostname is not returned. ${fallbackViewer}`,
    security: signedIn,
    responses: {
      200: privateResponse(json("Storage and encryption details", z.object({
        database: z.object({
          provider: z.enum(["Neon", "PostgreSQL"]),
          regionCode: nullableText,
          regionLabel: z.string(),
        }),
        encryption: z.object({
          atRest: z.literal("AES-256"),
          inTransit: z.literal("TLS 1.2 or 1.3"),
          sensitiveFields: z.literal("AES-256-GCM"),
          onDevice: z.literal("SQLCipher (AES-256)"),
        }),
      }))),
      401: privateResponse(error("Sign-in required")),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/account/export",
    summary: "Download the current account's data as a ZIP",
    description: "Requires durable database storage and an authenticated viewer. The archive contains an internal README describing its contents.",
    security: signedIn,
    responses: {
      200: privateResponse({
        description: "ZIP attachment",
        headers: {
          "Content-Disposition": {
            required: true,
            description: 'Attachment filename is pearl-export-YYYY-MM-DD.zip, dated in UTC.',
            schema: { type: "string" },
          },
        },
        content: { "application/zip": { schema: { type: "string", format: "binary" } } },
      }),
      401: privateResponse(error("Sign-in required")),
      429: privateResponse(retryAfter("Account export rate limit reached")),
      502: privateResponse(error("Could not build the export")),
      503: privateResponse(error("Application or durable database storage is unavailable")),
    },
  });

  const providerAccessErrors = {
    401: privateResponse(error("Sign-in required")),
    503: privateResponse(error("Application or durable database storage is unavailable")),
  };
  registry.registerPath({
    method: "get",
    path: "/api/account/providers",
    summary: "List linked sign-in providers and password status",
    description: "Returns linked non-credential accounts, plus separate flags for password presence and Google and Apple configuration.",
    security: signedIn,
    responses: {
      200: privateResponse(json("Sign-in provider summary", providerSummary)),
      ...providerAccessErrors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/account/providers",
    summary: "Set an initial password or unlink a sign-in provider",
    description: "Setting a password cannot replace an existing password. Unlinking cannot remove the last sign-in method. The response includes the updated provider summary.",
    security: signedIn,
    request: { body: body(providerUpdate) },
    responses: {
      200: privateResponse(json("Updated sign-in provider summary", providerSummary.extend(ok.shape))),
      400: privateResponse(error("Invalid request, password could not be set, or unlinking would remove the last sign-in method")),
      ...providerAccessErrors,
      404: privateResponse(error("No matching linked provider account")),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/apple-authorization-code",
    summary: "Register native Sign in with Apple authorization",
    description: `Call after Apple sign-in. If available, the refresh token is stored for later revocation and is never returned. This endpoint neither creates a session nor invalidates an existing one on failure. ${fallbackViewer}`,
    security: signedIn,
    request: { body: body(z.object({
      authorizationCode: z.string().trim().min(1).describe("Short-lived authorization code from native Sign in with Apple."),
    })) },
    responses: {
      200: privateResponse(json("Handled; storage may be skipped if encryption is unavailable, there is no linked Apple account, or Apple supplies no refresh token", ok)),
      400: privateResponse(error("Missing or blank authorization code, including malformed JSON")),
      401: privateResponse(error("Sign-in required")),
      429: privateResponse(retryAfter("Apple authorization rate limit reached")),
      502: privateResponse(error("Could not process or store Apple authorization; prior sign-in is unaffected")),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/email-status",
    summary: "Check whether an email belongs to a Pearl user",
    description: "Unauthenticated, IP-rate-limited lookup used by email-first sign-in. Matches the user record regardless of sign-in provider and returns no other account information.",
    security: publicAccess,
    request: { body: body(z.object({
      email: z.string().regex(/^\s*[^\s@]+@[^\s@]+\.[^\s@]+\s*$/).describe("Trimmed and lowercased before lookup."),
    })) },
    responses: {
      200: json("Whether the address matches a user", z.object({ exists: z.boolean() })),
      400: error("Malformed JSON or invalid email"),
      429: retryAfter("Email lookups rate limited"),
      503: json("Database or auth not ready; false does not imply the address is unknown", z.object({ exists: z.literal(false) })),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/password-auth/login",
    summary: "Sign in with the deployment's shared password",
    description: "Available only in shared-password mode. This is separate from Better Auth email/password sign-in. No bearer token is returned in JSON; a native client in this mode may use the session cookie value as a bearer token.",
    security: publicAccess,
    request: {
      headers: z.object({ Origin: sameOrigin }),
      body: body(z.object({
        password: z.string().min(1).meta({ format: "password", writeOnly: true }).describe("Compared exactly, without trimming the submitted password."),
      })),
    },
    responses: {
      200: withSessionCookies(
        "Shared-password session created",
        "Sets separate 30-day eve_chat_session (HttpOnly) and eve_logged_in (sign-in hint only) cookies. Both are path /, SameSite=Lax, and Secure outside development.",
      ),
      401: error("Incorrect or missing password, including malformed JSON"),
      403: error("Missing or invalid same-origin header"),
      409: error("Shared-password mode is not active"),
      429: retryAfter("Sign-in attempts rate limited"),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/password-auth/logout",
    summary: "Clear shared-password sign-in cookies",
    description: "No active session is required. This only expires the shared-password and sign-in hint cookies; it does not revoke a saved bearer or sign out a Better Auth session.",
    security: publicAccess,
    request: { headers: z.object({ Origin: sameOrigin }) },
    responses: {
      200: withSessionCookies("Shared-password cookies cleared", "Expires the eve_chat_session and eve_logged_in cookies."),
      403: error("Missing or invalid same-origin header"),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/bootstrap",
    summary: "Get viewer, application readiness, and initial chat history",
    description: `Authentication is optional. A missing viewer returns null, not 401. Only a resolved viewer with a ready database receives chats; otherwise chats is empty and nextCursor is null. Use the cursor with GET /api/chats to read more. ${fallbackViewer}`,
    security: [...signedIn, {}],
    responses: {
      200: json("Bootstrap data", z.object({
        chats: z.array(bootstrapChat),
        nextCursor: nullableText,
        setupStatus,
        viewer: bootstrapViewer.nullable(),
      })),
    },
  });

  const durableIdentityError = error("A signed-in, non-anonymous viewer and durable database storage are required");
  for (const method of ["get", "post"]) {
    const save = method === "post";
    registry.registerPath({
      method,
      path: "/api/pearl-character",
      summary: `${save ? "Save" : "Get"} the current user's Pearl character`,
      description: save
        ? "Replace the signed-in account's character with a complete version 1 configuration. Partial updates and unknown fields are rejected."
        : "Returns the signed-in account's character or the default character when there is no valid saved configuration.",
      security: signedIn,
      request: {
        headers: z.object({
          "X-Pearl-Account-Id": z.string().optional().describe("Optional precondition to reject a changed session. Never selects the account."),
        }),
        ...(save && { body: body(characterSchema) }),
      },
      responses: {
        200: privateResponse(json("Current Pearl character", z.object({ character: characterSchema }))),
        ...(save && { 400: privateResponse(error("Malformed JSON or invalid character configuration")) }),
        401: privateResponse(durableIdentityError),
        409: privateResponse(error("The signed-in account differs from the expected account")),
        500: privateResponse(error("Could not load or save the character")),
      },
    });
  }
  registry.registerPath({
    method: "get",
    path: "/api/profile",
    summary: "Get the current user's identity profile",
    security: signedIn,
    responses: {
      200: privateResponse(json("Viewer and identity profile, or null profile if not created", z.object({
        viewer: viewerIdentity,
        profile: profileDto.nullable(),
      }))),
      401: durableIdentityError,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/profile",
    summary: "Update the current user's identity profile",
    description: "Send at least one profile field. Omitted fields are left unchanged. To protect reviewed changes from overwriting newer values, include expected with the previous values of every supplied field. On conflict, reload and review before retrying.",
    security: signedIn,
    request: { body: body(profileUpdate) },
    responses: {
      200: privateResponse(json("Saved identity profile", z.object({ profile: profileDto }))),
      400: error("Malformed JSON, no profile fields, or invalid field value"),
      401: durableIdentityError,
      409: error("Missing or mismatched reviewed value, or a concurrent profile change"),
      500: error("Could not save profile"),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/onboarding",
    summary: "Get the current user's onboarding state",
    description: `Returns pending version ${ONBOARDING_VERSION} defaults when there is no saved row. Older completed rows may have no upgrade outcome.`,
    security: signedIn,
    responses: {
      200: onboardingResponse("Current onboarding state"),
      401: durableIdentityError,
    },
  });
  registry.registerPath({
    method: "patch",
    path: "/api/onboarding",
    summary: "Save the current user's onboarding state",
    description: `Saves a full version ${ONBOARDING_VERSION} onboarding state, not a partial merge. Pending requires a null upgrade outcome, completed requires a non-null outcome, and skipped accepts either. The server sets completion or skip timestamps from the submitted status.`,
    security: signedIn,
    request: { body: body(onboardingUpdate) },
    responses: {
      200: onboardingResponse("Saved onboarding state"),
      400: error("Malformed JSON or invalid onboarding state"),
      401: durableIdentityError,
      500: error("Could not save onboarding"),
    },
  });
}
