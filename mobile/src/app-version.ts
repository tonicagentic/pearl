import Constants from "expo-constants";

type PearlExtra = {
  readonly pearlOta?: string;
};

type UpdatesModule = typeof import("expo-updates");

/** Lazy-load so a missing ExpoUpdates native module does not crash Settings. */
function loadUpdates(): UpdatesModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- sync; Settings reads this during render
    return require("expo-updates") as UpdatesModule;
  } catch {
    return null;
  }
}

/** Marketing / runtime version from the Expo config (e.g. `0.1.0-alpha.6`). */
export function getAppVersion(): string {
  return (
    Constants.expoConfig?.version ??
    Constants.nativeAppVersion ??
    "unknown"
  );
}

/** OTA label from `expo.extra.pearlOta` — free to bump without a native rebuild. */
export function getPearlOta(): string | null {
  const extra = Constants.expoConfig?.extra as PearlExtra | undefined;
  const value = extra?.pearlOta?.trim();
  return value ? value : null;
}

/** Native build, OTA bundle, and non-production channel diagnostics. */
export function getAppBuildDetail(): string {
  const nativeBuild = Constants.nativeBuildVersion?.trim();
  const ota = getPearlOta();
  const parts: string[] = [];
  if (nativeBuild) parts.push(nativeBuild);
  if (ota) parts.push(`OTA ${ota}`);

  if (__DEV__) {
    parts.push("dev");
    return parts.join(" · ") || "dev";
  }

  const Updates = loadUpdates();
  if (!Updates?.isEnabled) {
    return parts.join(" · ") || "unknown";
  }

  const channel = Updates.channel?.trim();
  if (channel && channel.toLowerCase() !== "production") {
    parts.push(channel);
  }

  if (Updates.isEmbeddedLaunch) {
    parts.push("embedded");
  } else {
    const updateId = Updates.updateId?.slice(0, 8);
    if (updateId) parts.push(updateId);
  }

  return parts.join(" · ") || "unknown";
}

/**
 * Short line for Settings: app version, OTA label, channel, and update id /
 * embedded so you can confirm which bundle is running.
 */
export function getAppVersionDetail(): string {
  return `${getAppVersion()} · ${getAppBuildDetail()}`;
}
