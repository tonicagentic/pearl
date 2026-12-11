import { getOutlookUserToken } from "@/lib/connections/tokens";

export type OutlookMailHit = {
  readonly id: string;
  readonly subject: string;
  readonly from: string | null;
  readonly receivedAt: string | null;
  readonly preview: string | null;
  readonly webLink: string | null;
  readonly isRead: boolean | null;
};

export type OutlookDraftResult = {
  readonly id: string;
  readonly subject: string;
  readonly webLink: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function graphFetch(
  token: string,
  path: string,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  const response = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!response.ok) {
    const err =
      asString(asRecord(body?.error)?.message) ??
      `Microsoft Graph ${path} failed (${response.status}).`;
    throw new Error(err);
  }
  return body ?? {};
}

export async function searchOutlookMail(input: {
  readonly userId: string;
  readonly query: string;
  readonly limit?: number;
}): Promise<readonly OutlookMailHit[]> {
  const token = await getOutlookUserToken(input.userId);
  const top = Math.min(Math.max(input.limit ?? 10, 1), 25);
  const search = encodeURIComponent(`"${input.query.replaceAll('"', "")}"`);
  const body = await graphFetch(
    token,
    `/me/messages?$search=${search}&$top=${top}&$select=id,subject,from,receivedDateTime,bodyPreview,webLink,isRead`,
  );
  const values = Array.isArray(body.value) ? body.value : [];
  return values
    .map((raw) => {
      const row = asRecord(raw);
      if (!row) return null;
      const id = asString(row.id);
      const subject = asString(row.subject) ?? "(no subject)";
      if (!id) return null;
      const from = asRecord(row.from);
      const email = asRecord(from?.emailAddress);
      return {
        id,
        subject,
        from: asString(email?.address) ?? asString(email?.name),
        receivedAt: asString(row.receivedDateTime),
        preview: asString(row.bodyPreview)?.slice(0, 280) ?? null,
        webLink: asString(row.webLink),
        isRead: typeof row.isRead === "boolean" ? row.isRead : null,
      } satisfies OutlookMailHit;
    })
    .filter((row): row is OutlookMailHit => row != null);
}

export async function createOutlookDraft(input: {
  readonly userId: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
}): Promise<OutlookDraftResult> {
  const token = await getOutlookUserToken(input.userId);
  const recipients = input.to
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((address) => ({ emailAddress: { address } }));
  if (recipients.length === 0) {
    throw new Error("At least one recipient is required.");
  }

  const body = await graphFetch(token, "/me/messages", {
    method: "POST",
    body: JSON.stringify({
      subject: input.subject,
      body: {
        contentType: "Text",
        content: input.body,
      },
      toRecipients: recipients,
    }),
  });

  const id = asString(body.id);
  if (!id) throw new Error("Outlook draft was created without an id.");
  return {
    id,
    subject: asString(body.subject) ?? input.subject,
    webLink: asString(body.webLink),
  };
}
