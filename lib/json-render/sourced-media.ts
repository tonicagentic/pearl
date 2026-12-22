export type MediaKind = "PhotoStrip" | "IllustratedRows";

export const mediaSize = {
  PhotoStrip: { width: 105, height: 140, borderRadius: 16 },
  IllustratedRows: { width: 84, height: 126, borderRadius: 12 },
} as const;

export type MediaItem = {
  label: string;
  description: string;
  image: string | null;
  imageSource: string | null;
  imageCredit: string;
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function https(value: unknown): string | null {
  const src = text(value);
  if (!/^https:\/\/[^/]/i.test(src)) return null;
  try {
    const url = new URL(src);
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

// Streamed specs bypass catalog validation. Never request a photo without a
// usable source page, but keep its text available even if the image is missing.
export function mediaItems(kind: MediaKind, value: unknown): MediaItem[] {
  if (!Array.isArray(value)) return [];
  const items: MediaItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const label = text(kind === "PhotoStrip" ? item.alt : item.title);
    if (!label) continue;
    const imageSource = https(item.imageSource);
    items.push({
      label,
      description: kind === "IllustratedRows" ? text(item.description) : "",
      image: imageSource && https(item.image),
      imageSource,
      imageCredit: text(item.imageCredit),
    });
  }
  return items;
}

export function photoSourceLabel(item: MediaItem): string {
  const host = item.imageSource ? new URL(item.imageSource).hostname : "";
  return [item.label, "Photo source", item.imageCredit, host].filter(Boolean).join(" · ");
}
