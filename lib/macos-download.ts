/** Validated public Mac download URL from `PEARL_MACOS_DOWNLOAD_URL`. */
export function macosDownloadURL() {
  const raw = process.env.PEARL_MACOS_DOWNLOAD_URL?.trim();
  if (!raw) return undefined;
  const url = URL.parse(raw);
  if (
    url?.protocol !== "https:" ||
    !url.hostname.endsWith(".public.blob.vercel-storage.com") ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    !/\/Pearl-\d+\.\d+\.\d+-[1-9]\d*\.(dmg|zip)$/.test(url.pathname)
  ) {
    return undefined;
  }
  return url.href;
}
