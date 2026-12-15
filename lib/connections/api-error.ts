/** Safe client-facing API errors. Never used to surface connector UIDs. */

export async function readResponseError(
  response: Response,
  fallback: string,
): Promise<string> {
  const data = (await response.json().catch(() => null)) as
    | { error?: unknown }
    | null;
  if (typeof data?.error === "string") {
    const trimmed = data.error.trim();
    if (trimmed) return trimmed;
  }
  const base = fallback.replace(/\.\s*$/, "");
  return `${base} (${response.status}).`;
}
