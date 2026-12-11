import { getSlackUserToken } from "@/lib/connections/tokens";

export type SlackSearchHit = {
  readonly channel: string | null;
  readonly sender: string | null;
  readonly timestamp: string | null;
  readonly text: string;
  readonly permalink: string | null;
};

export type SlackChannelMessage = {
  readonly sender: string | null;
  readonly timestamp: string | null;
  readonly text: string;
};

async function slackGet(
  token: string,
  method: string,
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  const url = new URL(`https://slack.com/api/${method}`);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!response.ok || !body) {
    throw new Error(`Slack API ${method} failed (${response.status}).`);
  }
  if (body.ok !== true) {
    const err =
      typeof body.error === "string" ? body.error : "unknown_error";
    throw new Error(`Slack API ${method}: ${err}`);
  }
  return body;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function searchSlackMessages(input: {
  readonly userId: string;
  readonly query: string;
  readonly channel?: string | null;
  readonly limit?: number;
}): Promise<readonly SlackSearchHit[]> {
  const token = await getSlackUserToken(input.userId);
  const query = input.channel
    ? `${input.query} in:${input.channel}`
    : input.query;
  const body = await slackGet(token, "search.messages", {
    query,
    count: String(Math.min(Math.max(input.limit ?? 10, 1), 25)),
    sort: "timestamp",
    sort_dir: "desc",
  });

  const messages = asRecord(body.messages);
  const matches = Array.isArray(messages?.matches) ? messages.matches : [];
  return matches
    .map((raw) => {
      const row = asRecord(raw);
      if (!row) return null;
      const channel = asRecord(row.channel);
      const text = asString(row.text) ?? asString(row.fallback) ?? "";
      if (!text) return null;
      return {
        channel: asString(channel?.name) ?? asString(row.channel),
        sender: asString(row.username) ?? asString(row.user),
        timestamp: asString(row.ts),
        text: text.slice(0, 500),
        permalink: asString(row.permalink),
      } satisfies SlackSearchHit;
    })
    .filter((row): row is SlackSearchHit => row != null);
}

async function resolveChannelId(
  token: string,
  channel: string,
): Promise<string> {
  const trimmed = channel.trim().replace(/^#/, "");
  if (/^[CGD][A-Z0-9]+$/i.test(trimmed)) return trimmed;

  const body = await slackGet(token, "conversations.list", {
    types: "public_channel,private_channel",
    exclude_archived: "true",
    limit: "200",
  });
  const channels = Array.isArray(body.channels) ? body.channels : [];
  for (const raw of channels) {
    const row = asRecord(raw);
    if (!row) continue;
    if (asString(row.name)?.toLowerCase() === trimmed.toLowerCase()) {
      const id = asString(row.id);
      if (id) return id;
    }
  }
  throw new Error(`Could not find Slack channel "${channel}".`);
}

export async function listSlackChannelMessages(input: {
  readonly userId: string;
  readonly channel: string;
  readonly limit?: number;
}): Promise<{
  readonly channelId: string;
  readonly messages: readonly SlackChannelMessage[];
}> {
  const token = await getSlackUserToken(input.userId);
  const channelId = await resolveChannelId(token, input.channel);
  const body = await slackGet(token, "conversations.history", {
    channel: channelId,
    limit: String(Math.min(Math.max(input.limit ?? 20, 1), 50)),
  });
  const messages = Array.isArray(body.messages) ? body.messages : [];
  return {
    channelId,
    messages: messages
      .map((raw) => {
        const row = asRecord(raw);
        if (!row) return null;
        const text = asString(row.text);
        if (!text) return null;
        return {
          sender: asString(row.username) ?? asString(row.user),
          timestamp: asString(row.ts),
          text: text.slice(0, 800),
        } satisfies SlackChannelMessage;
      })
      .filter((row): row is SlackChannelMessage => row != null),
  };
}
