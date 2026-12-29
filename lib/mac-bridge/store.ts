import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { macDeviceSecret, type MacGrant, type MacGrantInput } from "./contract.ts";

export type MacOperationStatus = "queued" | "claimed" | "completed" | "cancelled";
export type MacOperation = {
  id: string;
  chatId: string;
  grantId: string;
  sessionId: string;
  turnId: string;
  tool: string;
  status: MacOperationStatus;
  input: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  hasImage: boolean;
  wakeToken: string;
  waiting: boolean;
  createdAt: string;
};

const GRANT_TTL = sql`interval '2 hours'`;
const OPERATION_TTL = sql`interval '20 minutes'`;
const RETAIN = sql`interval '5 minutes'`;

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string | null | undefined): value is string => !!value && UUID.test(value);

async function rows<T extends Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await db.execute<T>(query)).rows as T[];
}

const operationColumns = sql`id, chat_id as "chatId", grant_id as "grantId", session_id as "sessionId",
  turn_id as "turnId", tool, status, input, result, image is not null as "hasImage",
  wake_token as "wakeToken", waiting, created_at::text as "createdAt"`;

export async function registerMacDevice(userId: string, name: string) {
  const id = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  await rows(sql`insert into mac_bridge_device (id, user_id, secret_hash, name)
    values (${id}, ${userId}, ${hash(secret)}, ${name})`);
  // Keep a bounded set of installs per account.
  await rows(sql`delete from mac_bridge_device where user_id = ${userId} and id in (
    select id from mac_bridge_device where user_id = ${userId} order by last_seen_at desc offset 10)`);
  return { deviceId: id, deviceSecret: secret };
}

export async function authenticateMacDevice(userId: string, deviceId: string | null, secret: string | null) {
  if (!isUuid(deviceId) || !secret || !macDeviceSecret.safeParse(secret).success) return false;
  const found = await rows(sql`update mac_bridge_device set last_seen_at = now()
    where id = ${deviceId} and user_id = ${userId} and secret_hash = ${hash(secret)} returning id`);
  return found.length > 0;
}

export async function removeMacDevice(userId: string, deviceId: string) {
  await rows(sql`delete from mac_bridge_device where id = ${deviceId} and user_id = ${userId}`);
}

/** Apply the Mac access of one prepared send. Returns the grant for this send. */
export async function applyMacGrant(
  userId: string, chatId: string, requestId: string, input: MacGrantInput | undefined,
): Promise<string | null> {
  if (!input) {
    await clearMacGrant(userId, chatId);
    return null;
  }
  if (input.resume) {
    const [current] = await rows<{ id: string }>(sql`select id from mac_bridge_grant
      where chat_id = ${chatId} and user_id = ${userId} and device_id = ${input.deviceId}
        and expires_at > now()
      order by turn_id is not null desc, created_at desc limit 1`);
    return current?.id ?? null;
  }
  const [grant] = await rows<{ id: string }>(sql`
    insert into mac_bridge_grant (chat_id, id, user_id, device_id, request_id, working_folder, expires_at)
    select c.id, ${randomUUID()}, ${userId}, ${input.deviceId}, ${requestId}, ${input.workingFolder}, now() + ${GRANT_TTL}
    from chat c where c.id = ${chatId} and c.user_id = ${userId} and c.kind = 'chat'
    on conflict (chat_id, request_id, device_id) do update set
      working_folder = excluded.working_folder, expires_at = excluded.expires_at
    returning id`);
  if (!grant) return null;
  await rows(sql`delete from mac_bridge_grant where chat_id = ${chatId} and user_id = ${userId}
    and id <> ${grant.id} ${input.queued ? sql`and device_id <> ${input.deviceId}` : sql``}`);
  await cancelWhere(sql`chat_id = ${chatId} and user_id = ${userId}
    and not exists (select 1 from mac_bridge_grant g where g.id = mac_bridge_operation.grant_id)`);
  return grant.id;
}

export async function clearMacGrant(userId: string, chatId: string) {
  const removed = await rows(sql`delete from mac_bridge_grant where chat_id = ${chatId} and user_id = ${userId} returning id`);
  if (removed.length) await cancelWhere(sql`chat_id = ${chatId} and user_id = ${userId}`);
}

/** Bind a prepared grant to the one turn that carries it. */
export async function claimMacGrant(userId: string, grantId: string, sessionId: string, turnId: string): Promise<MacGrant | null> {
  if (!isUuid(grantId) || !turnId) return null;
  const [grant] = await rows<MacGrant>(sql`
    update mac_bridge_grant g set session_id = ${sessionId}, turn_id = ${turnId}
    from chat c
    where g.id = ${grantId} and g.user_id = ${userId} and g.expires_at > now()
      and c.id = g.chat_id and c.user_id = ${userId}
      and (c.eve_session is null or c.eve_session->>'sessionId' = ${sessionId})
      and (g.turn_id is null or (g.turn_id = ${turnId} and g.session_id = ${sessionId}))
    returning g.id, g.chat_id as "chatId", g.device_id as "deviceId", g.working_folder as "workingFolder"`);
  return grant ?? null;
}

export async function liveMacGrant(userId: string, grantId: string, sessionId: string, turnId: string): Promise<MacGrant | null> {
  const [grant] = await rows<MacGrant>(sql`
    select id, chat_id as "chatId", device_id as "deviceId", working_folder as "workingFolder"
    from mac_bridge_grant where id = ${grantId} and user_id = ${userId}
      and session_id = ${sessionId} and turn_id = ${turnId} and expires_at > now()`);
  return grant ?? null;
}

export async function sweepMacOperations() {
  await rows(sql`delete from mac_bridge_operation where expires_at < now()`);
  await rows(sql`delete from mac_bridge_grant where expires_at < now()`);
}

export async function queueMacOperation(args: {
  userId: string; grant: MacGrant; sessionId: string; turnId: string; callId: string;
  tool: string; input: Record<string, unknown>;
}): Promise<MacOperation> {
  await sweepMacOperations();
  const [operation] = await rows<MacOperation>(sql`
    insert into mac_bridge_operation (id, user_id, chat_id, device_id, grant_id, session_id, turn_id,
      call_id, tool, input, wake_token, expires_at)
    values (${randomUUID()}, ${args.userId}, ${args.grant.chatId}, ${args.grant.deviceId}, ${args.grant.id},
      ${args.sessionId}, ${args.turnId}, ${args.callId}, ${args.tool}, ${JSON.stringify(args.input)}::jsonb,
      ${randomBytes(24).toString("base64url")}, now() + ${OPERATION_TTL})
    on conflict (session_id, call_id) do update set call_id = excluded.call_id
    returning ${operationColumns}`);
  return operation!;
}

export async function readMacOperation(userId: string, sessionId: string, id: string): Promise<MacOperation | null> {
  if (!isUuid(id)) return null;
  const [operation] = await rows<MacOperation>(sql`select ${operationColumns} from mac_bridge_operation
    where id = ${id} and user_id = ${userId} and session_id = ${sessionId} and expires_at > now()`);
  return operation ?? null;
}

/** Shorten retention once the tool has read the result. */
export async function consumeMacOperation(id: string) {
  await rows(sql`update mac_bridge_operation set input = null,
    expires_at = least(expires_at, now() + interval '2 minutes') where id = ${id}`);
}

export async function takeMacImage(id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const [row] = await rows<{ image: string | null }>(sql`
    with prior as (select id, image from mac_bridge_operation where id = ${id} for update)
    update mac_bridge_operation o set image = null from prior where o.id = prior.id
    returning prior.image`);
  return row?.image ?? null;
}

export async function deviceMacOperations(userId: string, deviceId: string) {
  const operations = await rows<Pick<MacOperation, "id" | "status">>(sql`
    select id, status from mac_bridge_operation
    where user_id = ${userId} and device_id = ${deviceId} and expires_at > now()
      and status in ('queued', 'claimed', 'cancelled')
    order by status = 'queued' desc, created_at desc limit 50`);
  const [active] = await rows(sql`select 1 from mac_bridge_grant
    where user_id = ${userId} and device_id = ${deviceId} and expires_at > now() limit 1`);
  return {
    queued: operations.filter(op => op.status === "queued").map(op => op.id),
    cancelled: operations.filter(op => op.status === "cancelled").map(op => op.id),
    active: !!active,
  };
}

export async function claimMacOperation(userId: string, deviceId: string, id: string) {
  if (!isUuid(id)) return null;
  const [operation] = await rows<MacOperation>(sql`
    update mac_bridge_operation set status = 'claimed'
    where id = ${id} and user_id = ${userId} and device_id = ${deviceId} and status = 'queued'
      and expires_at > now()
      and exists (select 1 from mac_bridge_grant g where g.id = mac_bridge_operation.grant_id and g.expires_at > now())
    returning ${operationColumns}`);
  return operation ?? null;
}

export async function completeMacOperation(
  userId: string, deviceId: string, id: string, result: Record<string, unknown>, image?: string,
): Promise<MacOperation | null> {
  if (!isUuid(id)) return null;
  const [operation] = await rows<MacOperation>(sql`
    update mac_bridge_operation set status = 'completed', input = null,
      result = ${JSON.stringify(result)}::jsonb, image = ${image ?? null}
    where id = ${id} and user_id = ${userId} and device_id = ${deviceId} and status = 'claimed'
      and expires_at > now()
    returning ${operationColumns}`);
  return operation ?? null;
}

async function cancelWhere(where: ReturnType<typeof sql>) {
  return rows<{ id: string; wakeToken: string; waiting: boolean }>(sql`
    update mac_bridge_operation set status = 'cancelled', input = null, result = null, image = null,
      expires_at = least(expires_at, now() + ${RETAIN})
    where status in ('queued', 'claimed') and ${where}
    returning id, wake_token as "wakeToken", waiting`);
}

export function cancelMacOperations(userId: string, scope: {
  deviceId?: string; chatId?: string; operationId?: string; sessionId?: string; turnId?: string;
}) {
  return cancelWhere(sql`user_id = ${userId}
    ${scope.deviceId ? sql`and device_id = ${scope.deviceId}` : sql``}
    ${scope.chatId ? sql`and chat_id = ${scope.chatId}` : sql``}
    ${scope.operationId ? sql`and id = ${scope.operationId}` : sql``}
    ${scope.sessionId ? sql`and session_id = ${scope.sessionId}` : sql``}
    ${scope.turnId ? sql`and turn_id = ${scope.turnId}` : sql``}`);
}

export async function revokeMacGrants(userId: string, deviceId: string, chatId?: string) {
  await rows(sql`delete from mac_bridge_grant where user_id = ${userId} and device_id = ${deviceId}
    ${chatId ? sql`and chat_id = ${chatId}` : sql``}`);
}

export async function markMacWaiting(userId: string, sessionId: string, id: string): Promise<MacOperation | null> {
  if (!isUuid(id)) return null;
  const [operation] = await rows<MacOperation>(sql`update mac_bridge_operation set waiting = true
    where id = ${id} and user_id = ${userId} and session_id = ${sessionId} and expires_at > now()
    returning ${operationColumns}`);
  return operation ?? null;
}

export async function settledMacWake(id: string, token: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const found = await rows(sql`select 1 from mac_bridge_operation
    where id = ${id} and wake_token = ${token} and status in ('completed', 'cancelled')`);
  return found.length > 0;
}
