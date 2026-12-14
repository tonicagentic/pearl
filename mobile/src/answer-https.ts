import { httpsImageSrc } from "../../lib/json-render/pdf-url";
import { isInAppWebUrl } from "./open-web-url";

/** Answer payloads need both the explicit HTTPS prefix and a parseable web URL. */
export function answerHttpsUrl(value: unknown): string | null {
  const url = typeof value === "string" ? httpsImageSrc(value) : null;
  return url && isInAppWebUrl(url) ? url : null;
}
