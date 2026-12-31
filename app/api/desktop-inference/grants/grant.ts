import { createHash, randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { CLIENT_MODEL_KEYS, DEFAULT_CLIENT_MODEL_KEY, resolveClientModelKey } from "@/agent/model-selection";
import { db } from "@/lib/db/client";
import { desktopError, privateHeaders } from "@/lib/desktop-replica/http";
import { getSetupStatus } from "@/lib/setup";

const sessionHeader = "x-pearl-code-session";
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export function isSessionID(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

export function desktopModel(requested: string) {
  const key = requested === "auto" ? DEFAULT_CLIENT_MODEL_KEY : requested;
  return Object.hasOwn(CLIENT_MODEL_KEYS, key) ? resolveClientModelKey(key) : undefined;
}

export async function issueGrant(
  request: Request, scope: { accountId: string; authMode: string },
  authSessionID: string, sessionID: string, model: string,
) {
  const token = randomBytes(32).toString("base64url");
  // Rotate on reissue. A delayed DELETE from the old host cannot revoke the replacement.
  const { rows } = await db.execute<{ expiresAt: string }>(sql`
    with expired as (
      delete from desktop_run_grant where user_id = ${scope.accountId}
        and code_session_id <> ${sessionID} and expires_at <= now()
    )
    insert into desktop_run_grant
      (token_hash, user_id, auth_session_id, code_session_id, issuer, auth_mode, model_key, expires_at)
    select ${digest(token)}, s.user_id, s.id, ${sessionID}, ${new URL(request.url).origin},
      ${scope.authMode}, ${model}, least(now() + interval '15 minutes', s.expires_at at time zone 'UTC')
    from "session" s
    where s.id = ${authSessionID} and s.user_id = ${scope.accountId}
      and s.expires_at at time zone 'UTC' > now()
    on conflict (user_id, issuer, code_session_id) do update set
      token_hash = excluded.token_hash, auth_session_id = excluded.auth_session_id,
      auth_mode = excluded.auth_mode, model_key = excluded.model_key, expires_at = excluded.expires_at
    returning extract(epoch from expires_at)::text as "expiresAt"
  `);
  if (!rows[0]) return desktopError("Sign in to continue.", 401);
  return Response.json({ token, sessionID, model, expiresAt: Number(rows[0].expiresAt) }, {
    headers: privateHeaders,
  });
}

// The grant has its own scheme so it can never be interpreted as an account bearer.
export function isGrantRequest(request: Request) {
  return request.headers.has(sessionHeader) || /^PearlRun\b/i.test(request.headers.get("authorization") ?? "");
}

function credentials(request: Request) {
  const token = /^PearlRun ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const sessionID = request.headers.get(sessionHeader);
  if (!token || !isSessionID(sessionID)) return null;
  return { hash: digest(token), sessionID, issuer: new URL(request.url).origin };
}

export function grantError(expired = false) {
  return Response.json({ error: {
    code: expired ? "desktop_grant_expired" : "desktop_grant_invalid",
    message: expired ? "Pearl Code inference grant expired. Resume in Pearl."
      : "Pearl Code inference grant is invalid or revoked. Resume in Pearl.",
  } }, { status: 401, headers: privateHeaders });
}

export async function verifyGrant(request: Request) {
  const grant = credentials(request);
  if (!grant) return grantError();
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") return desktopError("Pearl inference is unavailable.", 503);
  if (setup.authMode !== "email" && setup.authMode !== "vercel") return grantError();

  const { rows } = await db.execute<{ accountId: string; model: string; expired: boolean }>(sql`
    select g.user_id as "accountId", g.model_key as model,
      (g.expires_at <= now() or s.expires_at at time zone 'UTC' <= now()) as expired
    from desktop_run_grant g
    join "session" s on s.id = g.auth_session_id and s.user_id = g.user_id
    join "user" u on u.id = g.user_id and not u.is_anonymous
    where g.token_hash = ${grant.hash} and g.code_session_id = ${grant.sessionID}
      and g.issuer = ${grant.issuer} and g.auth_mode = ${setup.authMode}
  `);
  const row = rows[0];
  if (!row || row.expired) return grantError(row?.expired);
  return row;
}

export async function revokeGrant(request: Request) {
  const grant = credentials(request);
  if (!grant) return grantError();
  await db.execute(sql`delete from desktop_run_grant where token_hash = ${grant.hash}
    and code_session_id = ${grant.sessionID} and issuer = ${grant.issuer}`);
  return new Response(null, { status: 204, headers: privateHeaders });
}
