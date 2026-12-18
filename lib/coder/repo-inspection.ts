export type RepoInspection = {
  readonly instructions: readonly string[];
  readonly packageManagers: readonly string[];
  readonly nodeVersion: string | null;
  readonly checks: readonly string[];
  readonly expo: {
    readonly directory: string;
    readonly version: string | null;
    readonly runtimePolicy: string | null;
    readonly channels: readonly string[];
    readonly publicEnv: readonly string[];
  } | null;
};

function jsonRecord(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function scripts(record: Record<string, unknown> | null): Record<string, unknown> {
  const value = record?.scripts;
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/** Describe how to test a checkout from the files Pearl could read. */
export function inspectRepoFiles(files: {
  readonly rootPackage?: string | null;
  readonly mobilePackage?: string | null;
  readonly appJson?: string | null;
  readonly easJson?: string | null;
  readonly workflow?: string | null;
  readonly instructions?: readonly string[];
}): RepoInspection {
  const root = jsonRecord(files.rootPackage ?? null);
  const mobile = jsonRecord(files.mobilePackage ?? null);
  const app = jsonRecord(files.appJson ?? null)?.expo;
  const expo = app && typeof app === "object" && !Array.isArray(app)
    ? app as Record<string, unknown>
    : null;
  const eas = jsonRecord(files.easJson ?? null);
  const build = eas?.build;
  const profiles = build && typeof build === "object" && !Array.isArray(build)
    ? build as Record<string, unknown>
    : {};
  const channels = Object.entries(profiles).flatMap(([name, profile]) => {
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) return [];
    const channel = (profile as Record<string, unknown>).channel;
    return typeof channel === "string" ? [`${name}:${channel}`] : [];
  });
  const publicEnv = Object.values(profiles).flatMap((profile) => {
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) return [];
    const env = (profile as Record<string, unknown>).env;
    if (!env || typeof env !== "object" || Array.isArray(env)) return [];
    return Object.keys(env).filter((key) => key.startsWith("EXPO_PUBLIC_"));
  });
  const runtime = expo?.runtimeVersion;
  const policy = runtime && typeof runtime === "object" && !Array.isArray(runtime)
    ? (runtime as Record<string, unknown>).policy
    : null;
  const node = files.workflow?.match(/node-version:\s*['"]?([0-9]+(?:\.[0-9]+)*)/)?.[1] ?? null;
  const checks = [
    ...Object.entries(scripts(root)).filter(([name]) => /typecheck|test|lint/.test(name)).map(([name]) => `pnpm ${name}`),
    ...Object.entries(scripts(mobile)).filter(([name]) => /typecheck|test|lint/.test(name)).map(([name]) => `npm --prefix mobile ${name}`),
  ];
  if (files.workflow?.includes("pnpm typecheck")) checks.unshift("pnpm typecheck");
  if (files.workflow?.includes("npm test")) checks.push("npm --prefix mobile test");
  return {
    instructions: files.instructions ?? [],
    packageManagers: [
      files.rootPackage ? "pnpm" : "",
      files.mobilePackage ? "npm" : "",
    ].filter(Boolean),
    nodeVersion: node,
    checks: [...new Set(checks)],
    expo: expo ? {
      directory: files.mobilePackage || files.appJson ? "mobile" : ".",
      version: typeof expo.version === "string" ? expo.version : null,
      runtimePolicy: typeof policy === "string" ? policy : null,
      channels,
      publicEnv: [...new Set(publicEnv)],
    } : null,
  };
}
