export async function searchTicketmasterEvents(
  apiKey: string,
  options: {
    readonly keyword?: string;
    readonly city?: string;
    readonly startDateTime?: string;
    readonly size?: number;
  },
): Promise<
  readonly {
    readonly id: string;
    readonly name: string;
    readonly url?: string;
    readonly localDate?: string;
    readonly localTime?: string;
    readonly venue?: string;
    readonly city?: string;
    readonly minPrice?: number;
    readonly maxPrice?: number;
    readonly currency?: string;
  }[]
> {
  const params = new URLSearchParams({
    apikey: apiKey,
    size: String(Math.min(Math.max(options.size ?? 10, 1), 25)),
    sort: "date,asc",
  });
  if (options.keyword?.trim()) params.set("keyword", options.keyword.trim());
  if (options.city?.trim()) params.set("city", options.city.trim());
  if (options.startDateTime?.trim()) {
    params.set("startDateTime", options.startDateTime.trim());
  }

  const res = await fetch(
    `https://app.ticketmaster.com/discovery/v2/events.json?${params.toString()}`,
    { cache: "no-store" },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Ticketmaster API error (${res.status}): ${text.slice(0, 240) || res.statusText}`,
    );
  }
  const data = (await res.json()) as {
    _embedded?: {
      events?: Array<{
        id: string;
        name: string;
        url?: string;
        dates?: { start?: { localDate?: string; localTime?: string } };
        priceRanges?: Array<{
          min?: number;
          max?: number;
          currency?: string;
        }>;
        _embedded?: {
          venues?: Array<{ name?: string; city?: { name?: string } }>;
        };
      }>;
    };
  };

  return (data._embedded?.events ?? []).map((ev) => ({
    id: ev.id,
    name: ev.name,
    url: ev.url,
    localDate: ev.dates?.start?.localDate,
    localTime: ev.dates?.start?.localTime,
    venue: ev._embedded?.venues?.[0]?.name,
    city: ev._embedded?.venues?.[0]?.city?.name,
    minPrice: ev.priceRanges?.[0]?.min,
    maxPrice: ev.priceRanges?.[0]?.max,
    currency: ev.priceRanges?.[0]?.currency,
  }));
}
