import { z } from "zod";
import {
  CONNECTION_IDS,
  GOOGLE_WORKSPACE_CONNECTION_IDS,
} from "../../lib/connections/catalog.ts";
import {
  VAULT_PROVIDER_IDS,
  VAULT_PROVIDER_SPECS,
} from "../../lib/connections/credential-providers.ts";
import { body, error, id, json, signedIn } from "./schema.mjs";

const signIn = () => error("Sign-in required.");
const personal = () => error("A personal account is required.");
const personalOrigin = () => error("A personal account is required, or Origin does not match the request origin.");
const upstream = () => error("Could not start provider authorization.");
const rateLimited = (limit, seconds = 300) => ({
  ...error(`Too many requests (${limit} per ${seconds} seconds per viewer).`),
  headers: {
    "Retry-After": {
      description: "Seconds until another request is allowed.",
      required: true,
      schema: { type: "integer", minimum: 0 },
    },
  },
});
const noCache = {
  required: true,
  schema: { type: "string", const: "private, no-store" },
};

const writeOnlyString = (schema) => schema.openapi({ writeOnly: true });

const settings = "Connection settings";
const catalogs = "Integration catalogs";
const calendar = "Calendar accounts";
const google = "Google accounts";
const mail = "Mailboxes";
const browser = "Browser sessions";
const push = "Mobile push";

export function registerContracts(registry) {
  const ok = z.object({ ok: z.literal(true) });
  const trimmedNonempty = z.string().regex(/\S/);
  const optionalOrigin = z.object({
    Origin: z.string().optional().describe("If sent, must match the request URL's origin."),
  });
  const sameOriginBody = (schema, required = true) => ({
    headers: optionalOrigin,
    body: body(schema, required),
  });
  const register = (tag, operation, { noHeader = [], conditionalHeader = [] } = {}) => {
    const responses = Object.fromEntries(Object.entries(operation.responses).map(([code, response]) => {
      const status = Number(code);
      if (noHeader.includes(status)) return [code, response];
      return [code, {
        ...response,
        headers: {
          ...response.headers,
          "Cache-Control": conditionalHeader.includes(status)
            ? {
                ...noCache,
                required: false,
                description: "Only some branches include this header.",
              }
            : noCache,
        },
      }];
    }));
    registry.registerPath({ tags: [tag], security: signedIn, ...operation, responses });
  };

  const connectionId = z.enum(CONNECTION_IDS);
  const connectionInput = z.object({ id: connectionId });
  const connection = z.object({
    id: connectionId,
    label: z.string(),
    status: z.enum(["unavailable", "available", "unknown", "connected", "not-connected"]),
    detail: z.string().optional(),
    accountLabel: z.string().optional(),
  });
  const connectionResult = z.object({ connection });
  const oauthFields = {
    deviceCode: z.boolean().optional().describe("Request a user code as part of the authorization challenge; also selects the app return page."),
    returnToApp: z.boolean().optional().describe("Use the app return page instead of the web settings return page."),
    returnPath: z.string().optional().describe("An in-app path starting with a single slash. Invalid paths are ignored."),
  };
  const desktopScheme = z.string().optional().describe(
    "Set to pearl-dev to select the development desktop scheme on app returns. Omit or send pearl for the default scheme; other values are ignored.",
  );
  const oauthResult = z.object({
    url: z.url().openapi({ pattern: "^https://" }).describe("HTTPS authorization URL for the client to open."),
    userCode: z.string().optional().describe("Present when the provider supplies a user code."),
  });
  const oauthErrors = {
    401: signIn(),
    403: personalOrigin(),
    409: error("Required connector is not configured for this deployment."),
    429: rateLimited(12),
    502: upstream(),
  };

  register(settings, {
    method: "post", path: "/api/connections/authorize",
    summary: "Start authorization for a connection",
    description: "Returns a URL in JSON; this operation does not redirect. For a Google Workspace product, authorization creates or uses the sole Google account. If there are multiple accounts, use the Google accounts authorization endpoint to choose one.",
    request: sameOriginBody(connectionInput.extend({ ...oauthFields, desktopScheme })),
    responses: {
      ...oauthErrors,
      200: json("Authorization challenge", oauthResult.extend({
        accountId: id.optional().describe("Returned for Google Workspace connections."),
      })),
      400: error("Unknown connection ID or invalid JSON."),
      409: error("Connector is not configured, or a specific Google account must be chosen."),
    },
  });

  const providerId = z.enum(VAULT_PROVIDER_IDS);
  const credentialStatus = z.object({
    providerId,
    label: z.string(),
    status: z.enum(["connected", "not-connected", "unavailable"]),
    accountLabel: z.string().optional(),
    lastVerifiedAt: z.iso.datetime().nullable().optional(),
  });
  const credentialInput = z.union(VAULT_PROVIDER_IDS.map((provider) => z.object({
    providerId: z.literal(provider),
    fields: z.object(Object.fromEntries(VAULT_PROVIDER_SPECS[provider].fields.map((field) => {
      const string = field.optional ? z.string() : trimmedNonempty;
      const input = field.secret ? writeOnlyString(string) : string;
      return [field.key, field.optional ? input.optional() : input];
    }))),
  })));
  register(settings, {
    method: "get", path: "/api/connections/credentials",
    summary: "List credential-based connection statuses",
    description: "Returns one status per supported provider, not stored credential fields. When encrypted storage is not configured, the statuses are unavailable.",
    responses: {
      200: json("Sanitized credential statuses", z.object({ credentials: z.array(credentialStatus) })),
      401: signIn(),
      500: error("Could not load credential statuses."),
    },
  });
  register(settings, {
    method: "post", path: "/api/connections/credentials",
    summary: "Save a credential-based connection",
    description: "Accepts the provider's fields, verifies them as applicable, and saves them encrypted. Known fields are trimmed; non-string values and unrelated fields are ignored. The response is a status summary only.",
    request: { body: body(credentialInput) },
    responses: {
      200: json("Saved credential status", z.object({
        credential: credentialStatus.extend({
          status: z.literal("connected"),
          accountLabel: z.string(),
          lastVerifiedAt: z.iso.datetime(),
        }),
      })),
      400: error("Unknown provider, missing or rejected credential fields, or credentials could not be stored."),
      401: signIn(),
    },
  });
  register(settings, {
    method: "delete", path: "/api/connections/credentials",
    summary: "Delete a stored connection credential",
    description: "Removes the caller's stored credential, if present. Does not revoke it at the provider.",
    request: { query: z.object({ providerId }) },
    responses: {
      200: json("Credential removed or already absent", ok.extend({ providerId })),
      400: error("Missing or unknown providerId."),
      401: signIn(),
    },
  });

  const team = z.object({ id: z.string(), name: z.string(), slug: z.string() });
  const grant = connection.extend({
    requestedScopes: z.array(z.string()),
    grantedScopes: z.array(z.string()).optional(),
    missingScopes: z.array(z.string()).optional(),
    github: z.object({
      login: z.string(),
      hasRepoScope: z.boolean(),
      orgs: z.array(z.string()),
      availableRepos: z.array(z.object({
        fullName: z.string(), private: z.boolean(), htmlUrl: z.url(), description: z.string().nullable(),
      })),
      repos: z.array(z.object({
        fullName: z.string(), canPush: z.boolean(), blockedReason: z.string().optional(),
      })),
      manageUrl: z.url(),
    }).optional(),
    vercel: z.object({ username: z.string(), teams: z.array(team) }).optional(),
  });
  register(settings, {
    method: "get", path: "/api/connections/grants",
    summary: "List authorization grants and scope summaries",
    description: "Requires a personal account. Returns a row per connection. Live scope and provider-specific details are included only when available; provider credentials are not returned.",
    responses: {
      200: json("Grant summaries", z.object({ grants: z.array(grant) })),
      401: signIn(),
      403: personal(),
      429: rateLimited(20),
      503: error("Could not load grants."),
    },
  });

  const accountIdentity = { id, emailLabel: z.string().nullable(), nickname: z.string().nullable() };
  const mailboxState = z.enum(["connected", "not-connected", "unavailable", "unknown"]);
  const googleAccount = z.object({
    ...accountIdentity,
    status: z.enum([...mailboxState.options, "legacy"]),
    detail: z.string(),
    legacyConnectionIds: z.array(z.enum(GOOGLE_WORKSPACE_CONNECTION_IDS)),
  });
  const googleAccounts = z.object({ accounts: z.array(googleAccount) });
  const remainingGoogleAccounts = json("Remaining Google accounts", googleAccounts);

  register(settings, {
    method: "post", path: "/api/connections/revoke",
    summary: "Disconnect an authorized connection",
    description: "For most products, revokes the grant and returns refreshed connection status. For a Google Workspace product with one Google account, disconnects that account and returns the remaining account list instead. With multiple Google accounts, choose one through the Google accounts revoke endpoint.",
    request: sameOriginBody(connectionInput),
    responses: {
      200: json("Refreshed connection status or remaining Google accounts", z.union([connectionResult, googleAccounts])),
      400: error("Unknown connection ID or invalid JSON."),
      401: signIn(),
      403: personalOrigin(),
      404: error("The previously selected Google account no longer exists."),
      409: error("Connector is not configured, or a specific Google account must be chosen."),
      429: rateLimited(12),
      502: error("Could not disconnect the connection or Google account."),
    },
  }, { conditionalHeader: [401, 403] });

  register(settings, {
    method: "get", path: "/api/connections/status",
    summary: "List connection statuses",
    description: "Includes individual authorization status for personal sign-ins. Other authenticated deployments report app-level connector availability.",
    responses: {
      200: json("Connection catalog statuses", z.object({ connections: z.array(connection) })),
      401: signIn(),
    },
  });
  register(settings, {
    method: "post", path: "/api/connections/status",
    summary: "Refresh one connection's status",
    description: "Checks the signed-in user's grant without exposing its credentials. An authenticated viewer outside personal-account mode receives status unknown.",
    request: sameOriginBody(connectionInput),
    responses: {
      200: json("Current connection status", connectionResult),
      400: error("Unknown connection ID or invalid JSON."),
      401: signIn(),
      403: error("Origin does not match the request origin."),
      429: rateLimited(30),
      503: error("Could not check connection status."),
    },
  });

  const expoProject = z.object({
    id: z.string(), name: z.string(), slug: z.string(), fullName: z.string(),
    accountId: z.string(), accountName: z.string(), dashboardUrl: z.url(),
  });
  const vercelScope = {
    teamId: z.string().nullable(),
    teamName: z.string().nullable(),
    teamSlug: z.string().nullable(),
    dashboardUrl: z.url(),
  };
  const vercelProject = z.object({
    id: z.string(), name: z.string(), framework: z.string().nullable(),
    updatedAt: z.number().nullable(), ...vercelScope,
  });
  const vercelContext = {
    connected: z.literal(true), username: z.string(), teams: z.array(team),
    skippedTeams: z.array(team.extend({ reason: z.string() })),
  };
  const vercelDomain = z.object({
    name: z.string(), verified: z.boolean(), serviceType: z.string().nullable(),
    expiresAt: z.number().nullable(), ...vercelScope,
  });
  const vercelIntegration = z.object({
    id: z.string(), slug: z.string(), name: z.string(), status: z.string(),
    source: z.string().nullable(), installationType: z.string().nullable(),
    projectCount: z.number().int().nonnegative().nullable(), ...vercelScope,
  });
  const vercelStore = z.object({
    id: z.string(), name: z.string(), kind: z.enum(["blob", "postgres", "edge-config", "kv", "other"]),
    status: z.string().nullable(), region: z.string().nullable(), ...vercelScope,
  });
  const disconnected = { connected: z.literal(false), message: z.string() };
  const noProjects = (item) => z.object({
    ...disconnected, projects: z.array(item).max(0), truncated: z.literal(false),
  });
  const catalogErrors = {
    401: signIn(),
    403: personal(),
    429: rateLimited(20),
    502: error("Provider catalog request failed."),
    503: error("Could not load the catalog."),
  };
  register(catalogs, {
    method: "get", path: "/api/connections/expo/projects",
    summary: "List accessible Expo accounts and projects",
    description: "Requires a personal account. A missing grant or failed Expo identity check is reported as connected: false in HTTP 200. Results may be partial; truncated reports the server's paging or result cap.",
    responses: {
      ...catalogErrors,
      200: json("Expo project catalog or connection guidance", z.discriminatedUnion("connected", [
        z.object({
          connected: z.literal(true), username: z.string(),
          accounts: z.array(z.object({ id: z.string(), name: z.string(), isPersonal: z.boolean() })),
          projects: z.array(expoProject), truncated: z.boolean(),
        }),
        noProjects(expoProject),
      ])),
    },
  });
  register(catalogs, {
    method: "get", path: "/api/connections/vercel/projects",
    summary: "List accessible Vercel projects",
    description: "Lists personal and team projects visible to the caller's Vercel grant. Missing or rejected grants return connected: false in HTTP 200. The response indicates skipped teams and whether a server-side cap was reached.",
    responses: {
      ...catalogErrors,
      200: json("Vercel project catalog or connection guidance", z.discriminatedUnion("connected", [
        z.object({ ...vercelContext, projects: z.array(vercelProject), truncated: z.boolean() }),
        noProjects(vercelProject),
      ])),
    },
  });
  register(catalogs, {
    method: "get", path: "/api/connections/vercel/resources",
    summary: "List accessible Vercel domains, integrations, and storage",
    description: "Lists resources visible to the caller's Vercel grant across personal and team scopes. Missing or rejected grants return connected: false in HTTP 200. Truncation is reported by resource type on the connected branch.",
    responses: {
      ...catalogErrors,
      200: json("Vercel resource catalog or connection guidance", z.discriminatedUnion("connected", [
        z.object({
          ...vercelContext, domains: z.array(vercelDomain), integrations: z.array(vercelIntegration),
          stores: z.array(vercelStore),
          truncated: z.object({ domains: z.boolean(), integrations: z.boolean(), stores: z.boolean() }),
        }),
        z.object({
          ...disconnected, domains: z.array(vercelDomain).max(0), integrations: z.array(vercelIntegration).max(0),
          stores: z.array(vercelStore).max(0),
        }),
      ])),
    },
  });

  const calendarAccount = z.object({
    id, appleId: z.string(), nickname: z.string().nullable(),
    status: z.enum(["connected", "unavailable"]),
    detail: z.string().optional(), lastVerifiedAt: z.iso.datetime().nullable(),
  });
  const calendarAccounts = z.object({ accounts: z.array(calendarAccount) });
  register(calendar, {
    method: "get", path: "/api/calendar-accounts",
    summary: "List linked iCloud Calendar accounts",
    description: "Returns stored account summaries without probing iCloud. available indicates whether this deployment has configured encrypted credential storage.",
    responses: {
      200: json("Calendar accounts and linking availability", calendarAccounts.extend({ available: z.boolean() })),
      401: signIn(),
      403: personal(),
      429: rateLimited(30),
      503: error("Could not load calendar accounts."),
    },
  });
  register(calendar, {
    method: "post", path: "/api/calendar-accounts",
    summary: "Link an iCloud Calendar account",
    description: "Verifies access with an Apple ID and an app-specific password, then stores the password encrypted. The password is not returned.",
    request: sameOriginBody(z.object({
      appleId: z.string().regex(/@/).describe("Apple ID email address, trimmed and lowercased."),
      appSpecificPassword: writeOnlyString(trimmedNonempty),
      nickname: z.string().optional(),
    })),
    responses: {
      200: json("New calendar account and refreshed list", calendarAccounts.extend({
        account: calendarAccount.extend({ status: z.literal("connected"), lastVerifiedAt: z.iso.datetime() }),
      })),
      400: error("Missing, invalid or rejected credentials, Apple ID is already linked, or credential encryption failed."),
      401: signIn(),
      403: personalOrigin(),
      409: error("iCloud Calendar is not available on this deployment."),
      429: rateLimited(8),
      502: error("Could not link iCloud Calendar."),
    },
  });
  const requiredAccountId = z.object({ accountId: trimmedNonempty });
  register(calendar, {
    method: "post", path: "/api/calendar-accounts/revoke",
    summary: "Disconnect an iCloud Calendar account",
    description: "Deletes the caller's linked account and its stored credentials.",
    request: sameOriginBody(requiredAccountId),
    responses: {
      200: json("Remaining calendar accounts", calendarAccounts),
      400: error("accountId is required."),
      401: signIn(),
      403: personalOrigin(),
      404: error("Calendar account not found for the caller."),
      429: rateLimited(12),
      502: error("Could not disconnect the calendar account."),
    },
  });

  register(google, {
    method: "get", path: "/api/google-accounts",
    summary: "List Google Workspace accounts and authorization status",
    description: "Includes legacy product grants where present. The list contains account summaries, not OAuth tokens.",
    responses: {
      200: json("Google account summaries", googleAccounts),
      401: signIn(),
      403: personal(),
      429: rateLimited(30),
      503: error("Could not load Google accounts."),
    },
  }, { noHeader: [401] });
  register(google, {
    method: "patch", path: "/api/google-accounts",
    summary: "Update a Google account nickname",
    description: "Send null or a blank nickname to clear it. Nonblank nicknames are trimmed.",
    request: sameOriginBody(z.object({ accountId: z.string(), nickname: z.string().nullable() })),
    responses: {
      200: json("Refreshed Google accounts", googleAccounts),
      400: error("accountId and nickname are required."),
      401: signIn(),
      403: personalOrigin(),
      404: error("Google account not found for the caller."),
    },
  }, { noHeader: [401], conditionalHeader: [403] });
  register(google, {
    method: "post", path: "/api/google-accounts/authorize",
    summary: "Start Google Workspace account authorization",
    description: "Omit accountId or leave it blank to start authorization for a new account. Provide it to reauthorize an existing account. Open the returned URL; the API does not send a redirect.",
    request: sameOriginBody(z.object({ accountId: z.string().optional(), ...oauthFields }), false),
    responses: {
      ...oauthErrors,
      200: json("Google account authorization challenge", oauthResult.extend({ accountId: id })),
      404: error("Google account not found for the caller."),
    },
  });
  register(google, {
    method: "post", path: "/api/google-accounts/revoke",
    summary: "Disconnect a Google Workspace account",
    description: "Attempts to revoke the account's Workspace and applicable legacy grants and removes the account from Pearl. An already-missing provider grant does not prevent local removal.",
    request: sameOriginBody(requiredAccountId),
    responses: {
      200: remainingGoogleAccounts,
      400: error("accountId is required."),
      401: signIn(),
      403: personalOrigin(),
      404: error("Google account not found for the caller."),
      429: rateLimited(12),
      502: error("Could not disconnect the Google account."),
    },
  }, { noHeader: [401], conditionalHeader: [403] });

  const mailboxes = z.object({ mailboxes: z.array(z.object({
    ...accountIdentity, isLegacy: z.boolean(), status: mailboxState, detail: z.string(), canModify: z.boolean(),
  })) });
  register(mail, {
    method: "get", path: "/api/mailboxes",
    summary: "List Gmail mailbox connection summaries",
    description: "Returns a mailbox view of the caller's Google accounts. Legacy grants report connected with isLegacy set. No provider credentials are returned.",
    responses: {
      200: json("Mailbox summaries", mailboxes),
      401: signIn(),
      403: personal(),
      429: rateLimited(30),
      503: error("Could not load mailboxes."),
    },
  });
  register(mail, {
    method: "post", path: "/api/mailboxes/authorize",
    summary: "Start Gmail authorization for a mailbox",
    description: "Supply mailboxId to reauthorize a mailbox. Omit it or leave it blank to prepare the first mailbox or add a new one. Open the returned URL; the API does not send a redirect.",
    request: sameOriginBody(z.object({ mailboxId: z.string().optional(), ...oauthFields, desktopScheme }), false),
    responses: {
      ...oauthErrors,
      200: json("Mailbox authorization challenge", oauthResult.extend({ mailboxId: id })),
      404: error("Mailbox not found for the caller."),
      500: error("Could not prepare the mailbox."),
    },
  });
  register(mail, {
    method: "post", path: "/api/mailboxes/revoke",
    summary: "Disconnect a Gmail mailbox",
    description: "Attempts to revoke the Workspace and legacy Gmail grants, removes the mailbox, and returns the remaining mailbox summaries.",
    request: sameOriginBody(z.object({ mailboxId: trimmedNonempty })),
    responses: {
      200: json("Remaining mailbox summaries", mailboxes),
      400: error("mailboxId is required."),
      401: signIn(),
      403: personalOrigin(),
      404: error("Mailbox not found for the caller."),
      409: error("No Workspace or legacy Gmail connector is configured."),
      429: rateLimited(12),
      502: error("Could not disconnect the mailbox."),
    },
  });

  const savedSite = z.object({
    id, domain: z.string(), label: z.string(), lastUsedAt: z.iso.datetime(), expiresAt: z.iso.datetime().nullable(),
  });
  const siteInput = {
    domain: id.describe("Host or HTTP(S) URL to normalize to a site domain."),
    label: z.string().nullish().describe("Display label; defaults to the normalized domain if absent or blank."),
  };
  const browserUnavailable = error("Saved site sessions require the app to be ready and database storage configured.");
  register(browser, {
    method: "get", path: "/api/browser/site-sessions",
    summary: "List saved browser logins",
    description: "Only returns saved-site metadata for the authenticated viewer. When the deployment is not ready or lacks database storage, returns an empty list even without authentication.",
    security: [...signedIn, {}],
    responses: {
      200: json("Saved site summaries, or an empty list when storage is unavailable", z.object({ sites: z.array(savedSite) })),
      401: signIn(),
      429: rateLimited(60, 60),
    },
  });
  register(browser, {
    method: "post", path: "/api/browser/site-sessions",
    summary: "Save a browser login for a site",
    description: "Saves or replaces the caller's browser state for the normalized domain. The state is encrypted and never returned. Use the capture endpoint to save directly from a chat browser.",
    request: { body: body(z.object({
      ...siteInput,
      storageState: z.custom((value) => value != null).openapi({
        type: ["object", "array", "string", "number", "boolean"],
        writeOnly: true,
        description: "Opaque Playwright storage state. The route requires non-null JSON and does not validate its internal shape.",
      }),
    })) },
    responses: {
      200: json("Saved site summary", z.object({ site: savedSite })),
      400: error("Invalid JSON or domain, missing storage state, or the session could not be saved."),
      401: signIn(),
      429: rateLimited(20, 60),
      503: browserUnavailable,
    },
  });
  register(browser, {
    method: "delete", path: "/api/browser/site-sessions/{id}",
    summary: "Remove a saved browser login",
    request: { params: z.object({ id }) },
    responses: {
      200: json("Saved session removed", ok),
      401: signIn(),
      404: error("Saved site session not found for the caller."),
      429: rateLimited(30, 60),
      503: browserUnavailable,
    },
  });
  register(browser, {
    method: "post", path: "/api/browser/site-sessions/capture",
    summary: "Save a login from the caller's chat browser",
    description: "Captures the browser state for a chat owned by the viewer and saves it under the normalized site domain. The browser state is not returned.",
    request: { body: body(z.object({ chatId: id, ...siteInput })) },
    responses: {
      200: json("Session captured", ok.extend({ domain: z.string() })),
      400: error("Invalid JSON, missing chatId or domain, or the session could not be captured or saved."),
      401: signIn(),
      404: error("Chat not found for the caller."),
      429: rateLimited(10, 60),
      503: browserUnavailable,
    },
  });

  const pushAuthError = error("Sign in with durable storage configured.");
  const tokenInput = z.object({ token: writeOnlyString(trimmedNonempty) });
  register(push, {
    method: "post", path: "/api/push-tokens",
    summary: "Register an Expo push token",
    description: "Requires a viewer and database storage. Registers the device token for the current viewer or reassigns it if the device has changed accounts.",
    request: { body: body(tokenInput.extend({
      platform: z.string().optional().describe("Client platform. Missing or blank values are stored as unknown."),
    })) },
    responses: {
      200: json("Push token registered", ok),
      400: error("Invalid JSON, missing token, or registration failed."),
      401: pushAuthError,
    },
  }, { noHeader: [200, 400, 401] });
  register(push, {
    method: "delete", path: "/api/push-tokens",
    summary: "Remove an Expo push token",
    description: "Requires a viewer and database storage. Removing a token not registered to the current viewer also succeeds.",
    request: { body: body(tokenInput) },
    responses: {
      200: json("Push token removed or already absent for the caller", ok),
      400: error("Invalid JSON or missing token."),
      401: pushAuthError,
    },
  }, { noHeader: [200, 400, 401] });
}
