const BASE = "https://api.music.apple.com/v1";

async function appleMusicRequest<T>(
  developerToken: string,
  path: string,
  musicUserToken?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${developerToken}`,
  };
  if (musicUserToken?.trim()) {
    headers["Music-User-Token"] = musicUserToken.trim();
  }
  const res = await fetch(`${BASE}${path}`, { headers, cache: "no-store" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Apple Music API error (${res.status}): ${text.slice(0, 240) || res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

export async function searchAppleMusicCatalog(
  developerToken: string,
  term: string,
  options?: {
    readonly storefront?: string;
    readonly types?: string;
    readonly limit?: number;
  },
): Promise<{
  readonly songs: readonly {
    readonly id: string;
    readonly name: string;
    readonly artistName: string;
    readonly albumName?: string;
    readonly url?: string;
  }[];
  readonly albums: readonly {
    readonly id: string;
    readonly name: string;
    readonly artistName: string;
    readonly url?: string;
  }[];
}> {
  const storefront = options?.storefront?.trim() || "us";
  const params = new URLSearchParams({
    term: term.trim(),
    types: options?.types?.trim() || "songs,albums",
    limit: String(Math.min(Math.max(options?.limit ?? 8, 1), 20)),
  });
  const data = await appleMusicRequest<{
    results?: {
      songs?: {
        data?: Array<{
          id: string;
          attributes?: {
            name?: string;
            artistName?: string;
            albumName?: string;
            url?: string;
          };
        }>;
      };
      albums?: {
        data?: Array<{
          id: string;
          attributes?: {
            name?: string;
            artistName?: string;
            url?: string;
          };
        }>;
      };
    };
  }>(developerToken, `/catalog/${encodeURIComponent(storefront)}/search?${params.toString()}`);

  return {
    songs: (data.results?.songs?.data ?? []).map((s) => ({
      id: s.id,
      name: s.attributes?.name ?? "",
      artistName: s.attributes?.artistName ?? "",
      albumName: s.attributes?.albumName,
      url: s.attributes?.url,
    })),
    albums: (data.results?.albums?.data ?? []).map((a) => ({
      id: a.id,
      name: a.attributes?.name ?? "",
      artistName: a.attributes?.artistName ?? "",
      url: a.attributes?.url,
    })),
  };
}

export async function listAppleMusicPlaylists(
  developerToken: string,
  musicUserToken: string,
  limit = 20,
): Promise<
  readonly {
    readonly id: string;
    readonly name: string;
    readonly description?: string;
  }[]
> {
  const data = await appleMusicRequest<{
    data?: Array<{
      id: string;
      attributes?: {
        name?: string;
        description?: { standard?: string };
      };
    }>;
  }>(
    developerToken,
    `/me/library/playlists?limit=${Math.min(Math.max(limit, 1), 50)}`,
    musicUserToken,
  );

  return (data.data ?? []).map((p) => ({
    id: p.id,
    name: p.attributes?.name ?? "Untitled playlist",
    description: p.attributes?.description?.standard,
  }));
}
