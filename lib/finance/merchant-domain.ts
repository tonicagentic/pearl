/**
 * Resolve a brand website host for merchant favicons.
 * Only returns domains from a curated map — never invents hosts for unknown names.
 */

/** Known merchant keys / name tokens → website host (no scheme). */
export const KNOWN_MERCHANT_DOMAINS: Record<string, string> = {
  uber: "uber.com",
  lyft: "lyft.com",
  waymo: "waymo.com",
  starbucks: "starbucks.com",
  mcdonald: "mcdonalds.com",
  mcdonalds: "mcdonalds.com",
  kfc: "kfc.com",
  united: "united.com",
  sparkfun: "sparkfun.com",
  touchstone: "touchstoneclimbing.com",
  amazon: "amazon.com",
  target: "target.com",
  netflix: "netflix.com",
  youtube: "youtube.com",
  airbnb: "airbnb.com",
  vercel: "vercel.com",
  github: "github.com",
  neon: "neon.tech",
  apple: "apple.com",
  peet: "peets.com",
  "shake shack": "shakeshack.com",
  strava: "strava.com",
  crunch: "crunch.com",
  gap: "gap.com",
  abercrombie: "abercrombie.com",
  linkedin: "linkedin.com",
  comcast: "xfinity.com",
  xcel: "xcelenergy.com",
  venmo: "venmo.com",
  "capital one": "capitalone.com",
  irs: "irs.gov",
  freetaxusa: "freetaxusa.com",
  hbomax: "max.com",
  "prime video": "primevideo.com",
  bodega: "bodega.com",
};

export function faviconUrlForDomain(domain: string, size = 64): string {
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  if (!host) return "";
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=${size}`;
}

/**
 * Match longest known key against merchant keys and display name tokens.
 * Returns null when nothing in the curated map matches.
 */
export function resolveMerchantDomain(opts: {
  name?: string | null;
  keys?: string[];
}): string | null {
  const candidates = [
    ...(opts.keys ?? []),
    ...(opts.name ? [opts.name] : []),
  ]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (candidates.length === 0) return null;

  const entries = Object.entries(KNOWN_MERCHANT_DOMAINS).sort(
    (a, b) => b[0].length - a[0].length,
  );

  for (const candidate of candidates) {
    for (const [key, domain] of entries) {
      if (
        candidate === key ||
        candidate.startsWith(key + " ") ||
        candidate.includes(" " + key + " ") ||
        candidate.endsWith(" " + key) ||
        candidate.split(/\s+/).some((t) => t === key || t.startsWith(key))
      ) {
        return domain;
      }
    }
  }

  return null;
}
