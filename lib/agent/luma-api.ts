const BASE = "https://public-api.lu.ma/public/v1";

async function lumaRequest<T>(apiKey: string, path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "x-luma-api-key": apiKey },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Luma API error (${res.status}): ${text.slice(0, 240) || res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

export async function listLumaEvents(
  apiKey: string,
  options?: { readonly after?: string; readonly limit?: number },
): Promise<
  readonly {
    readonly apiId: string;
    readonly name: string;
    readonly startAt?: string;
    readonly endAt?: string;
    readonly url?: string;
    readonly location?: string;
  }[]
> {
  const params = new URLSearchParams();
  if (options?.after) params.set("after", options.after);
  params.set("pagination_limit", String(Math.min(Math.max(options?.limit ?? 20, 1), 50)));
  const data = await lumaRequest<{
    entries?: Array<{
      api_id: string;
      event?: {
        api_id?: string;
        name?: string;
        start_at?: string;
        end_at?: string;
        url?: string;
        geo_address_json?: { full_address?: string; city?: string };
      };
    }>;
  }>(apiKey, `/calendar/list-events?${params.toString()}`);

  return (data.entries ?? []).map((entry) => ({
    apiId: entry.event?.api_id ?? entry.api_id,
    name: entry.event?.name ?? "Untitled event",
    startAt: entry.event?.start_at,
    endAt: entry.event?.end_at,
    url: entry.event?.url,
    location:
      entry.event?.geo_address_json?.full_address ??
      entry.event?.geo_address_json?.city,
  }));
}

export async function listLumaGuests(
  apiKey: string,
  eventApiId: string,
  limit = 50,
): Promise<
  readonly {
    readonly apiId: string;
    readonly name?: string;
    readonly email?: string;
    readonly approvalStatus?: string;
    readonly checkedInAt?: string | null;
  }[]
> {
  const params = new URLSearchParams({
    event_api_id: eventApiId,
    pagination_limit: String(Math.min(Math.max(limit, 1), 100)),
  });
  const data = await lumaRequest<{
    entries?: Array<{
      api_id: string;
      guest?: {
        name?: string;
        user_name?: string;
        email?: string;
        user_email?: string;
        approval_status?: string;
        checked_in_at?: string | null;
      };
    }>;
  }>(apiKey, `/event/get-guests?${params.toString()}`);

  return (data.entries ?? []).map((entry) => ({
    apiId: entry.api_id,
    name: entry.guest?.name ?? entry.guest?.user_name,
    email: entry.guest?.email ?? entry.guest?.user_email,
    approvalStatus: entry.guest?.approval_status,
    checkedInAt: entry.guest?.checked_in_at ?? null,
  }));
}
