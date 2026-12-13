import { Linking, Platform } from "react-native";
import { router } from "expo-router";

/** True when the URL can be previewed in the in-app browser. */
export function isInAppWebUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Open http(s) links in the in-app browser; everything else uses the system handler. */
export function openWebUrl(url: string): void {
  if (Platform.OS === "web" || !isInAppWebUrl(url)) {
    openWebUrlExternally(url);
    return;
  }
  router.push({
    pathname: "/browser",
    params: { url },
  });
}

const ALLOWED_EXTERNAL_SCHEMES = new Set(["https:", "http:", "mailto:"]);

/** True when the URL uses an allowlisted external scheme (blocks tel:, sms:, javascript:, etc.). */
export function isAllowedExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return ALLOWED_EXTERNAL_SCHEMES.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

/** Hand the URL to Safari / Chrome / the OS (allowlisted schemes only). */
export function openWebUrlExternally(url: string): void {
  if (!isAllowedExternalUrl(url)) return;
  void Linking.openURL(url).catch(() => {});
}
