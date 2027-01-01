import { get } from "@vercel/blob";

/** Match the byte length and strong ETag returned by Blob list/head. */
export function getPrivateBlobIdentity(
  pathname: string,
  options: { abortSignal?: AbortSignal; ifNoneMatch?: string } = {},
) {
  // The CDN can otherwise return Brotli with a weak ETag and no Content-Length.
  return get(pathname, {
    ...options,
    access: "private",
    useCache: false,
    headers: { "Accept-Encoding": "identity" },
  });
}
