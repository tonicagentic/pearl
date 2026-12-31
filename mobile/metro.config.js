const fs = require("node:fs");
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { withAui } = require("@assistant-ui/metro");
const { withUniwindConfig } = require("uniwind/metro");
const { withWebDevProxy } = require("./web-dev-proxy");

const config = withUniwindConfig(
  withAui(getDefaultConfig(__dirname)),
  {
    cssEntryFile: "./global.css",
    dtsFile: "./uniwind-types.d.ts",
  },
);

// expo-sqlite's web worker imports its wa-sqlite .wasm binary; Metro only
// resolves it once wasm is a known asset extension.
config.resolver.assetExts = [...new Set([...(config.resolver.assetExts ?? []), "wasm"])];

// Shared helpers live in the web app's `lib/` (usage, json-render, …).
// Watch that tree so Metro can resolve relative imports from mobile.
// Files under `../lib` import `@json-render/*`; Metro's hierarchical lookup
// from those files never reaches `mobile/node_modules`, so pin those packages
// explicitly. Do not add the repo-root node_modules to the search path — that
// pulls web Expo installs and breaks native modules (ExpoAsset).
const repoRoot = path.resolve(__dirname, "..");
const repoLib = path.resolve(repoRoot, "lib");
const mobileNodeModules = path.resolve(__dirname, "node_modules");
config.watchFolders = [...new Set([...(config.watchFolders ?? []), repoLib])];
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules ?? {}),
  "@json-render/core": path.resolve(mobileNodeModules, "@json-render/core"),
  "@json-render/react-native": path.resolve(
    mobileNodeModules,
    "@json-render/react-native",
  ),
  // Same hierarchical-lookup gap as @json-render: `../lib` imports `eve/client`.
  eve: path.resolve(mobileNodeModules, "eve"),
  // `../lib/streaming-text-reveal` imports `react`; resolve from mobile, not the
  // web root (adding root node_modules breaks native ExpoAsset).
  react: path.resolve(mobileNodeModules, "react"),
  three: path.resolve(mobileNodeModules, "three"),
  zod: path.resolve(mobileNodeModules, "zod"),
  clsx: path.resolve(mobileNodeModules, "clsx"),
  "tailwind-merge": path.resolve(mobileNodeModules, "tailwind-merge"),
};

// uniwind styles React Native components by redirecting every
// `import ... from "react-native"` to its own className-aware wrappers. Its
// resolver skips files that come from "the react-native package" by matching
// the substring `/react-native/` in the importing module's path — which also
// matches any package whose NAME contains react-native, such as
// @assistant-ui/react-native. For those packages the redirect never happens:
// the elements' classNames reach plain RN components, which drop them, so the
// thread renders unstyled (no flex layout, default black text).
//
// Force the redirect for third-party packages. uniwind's own files and the
// real react-native package keep the untouched resolution, matching what
// uniwind's heuristic was meant to do. Web already works: react-native-web
// consumes className natively, so the override is native-only.
const nodeModules = `${path.sep}node_modules${path.sep}`;
const isRealReactNativeOrigin = (originPath) =>
  originPath.includes(`${nodeModules}react-native${path.sep}`) ||
  originPath.includes(`${nodeModules}@react-native${path.sep}`);
// uniwind's own wrappers import react-native to re-export the real
// components; redirecting them would recurse forever.
const isUniwindOrigin = (originPath) =>
  originPath.includes(`${nodeModules}uniwind${path.sep}`);

function fileExists(candidate) {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

/** `@/lib/utils` lives in mobile. Other `@/lib/*` helpers live in the repo `lib/`. */
function sharedLibModule(moduleName) {
  if (!moduleName.startsWith("@/lib/") || moduleName === "@/lib/utils") {
    return null;
  }
  const rel = moduleName.slice("@/".length);
  const mobileBase = path.resolve(__dirname, rel);
  if (
    fileExists(`${mobileBase}.ts`) ||
    fileExists(`${mobileBase}.tsx`) ||
    fileExists(path.join(mobileBase, "index.ts"))
  ) {
    return null;
  }
  const sharedBase = path.resolve(repoRoot, rel);
  if (fileExists(`${sharedBase}.ts`)) return `${sharedBase}.ts`;
  if (fileExists(`${sharedBase}.tsx`)) return `${sharedBase}.tsx`;
  if (fileExists(path.join(sharedBase, "index.ts"))) {
    return path.join(sharedBase, "index.ts");
  }
  return null;
}

const previousResolveRequest = config.resolver.resolveRequest;

/** Packages imported by `../lib` are not visible to Metro's parent walk. */
function resolvePinnedPackage(moduleName) {
  const packageName = moduleName.startsWith("@")
    ? moduleName.split("/").slice(0, 2).join("/")
    : moduleName.split("/")[0];
  const pinnedRoot = config.resolver.extraNodeModules?.[packageName];
  if (typeof pinnedRoot !== "string") return null;
  // Node's resolver picks three's CommonJS entry, which calls
  // `process.emitWarning` on load. React Native has no such function, so
  // loading it is a fatal error. Always bundle the ES module build.
  if (moduleName === "three") {
    return path.join(pinnedRoot, "build", "three.module.js");
  }
  try {
    return require.resolve(moduleName, { paths: [pinnedRoot, mobileNodeModules] });
  } catch {
    return null;
  }
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const origin = context.originModulePath ?? "";
  const originOutsideMobile =
    origin.length > 0 && !origin.startsWith(`${__dirname}${path.sep}`);
  if (
    originOutsideMobile &&
    !moduleName.startsWith(".") &&
    !path.isAbsolute(moduleName)
  ) {
    const pinned = resolvePinnedPackage(moduleName);
    if (pinned) {
      return { type: "sourceFile", filePath: pinned };
    }
  }
  const shared = sharedLibModule(moduleName);
  if (shared) {
    return context.resolveRequest(context, shared, platform);
  }
  // Uniwind 1.12 redirects this react-native-web export to
  // uniwind/components/InputAccessoryView, but it ships no web wrapper for it.
  // Keep the actual react-native-web implementation for this import only.
  if (
    platform === "web" &&
    moduleName === "./exports/InputAccessoryView" &&
    context.originModulePath.endsWith(
      `${nodeModules}react-native-web${path.sep}dist${path.sep}index.js`,
    )
  ) {
    return context.resolveRequest(context, moduleName, platform);
  }
  if (
    platform !== "web" &&
    moduleName === "react-native" &&
    context.originModulePath &&
    context.originModulePath.includes(nodeModules) &&
    !isRealReactNativeOrigin(context.originModulePath) &&
    !isUniwindOrigin(context.originModulePath)
  ) {
    return context.resolveRequest(context, "uniwind/components", platform);
  }
  // Shared `lib/usage` modules use Node-style `.ts` import specifiers. Metro
  // resolves the path as written, so strip the extension before looking up.
  if (typeof moduleName === "string" && moduleName.endsWith(".ts")) {
    const withoutTs = moduleName.slice(0, -3);
    if (previousResolveRequest) {
      return previousResolveRequest(context, withoutTs, platform);
    }
    return context.resolveRequest(context, withoutTs, platform);
  }
  if (previousResolveRequest) {
    return previousResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

const previousEnhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) =>
  withWebDevProxy(
    previousEnhanceMiddleware?.(middleware, server) ?? middleware,
    process.env.EXPO_PUBLIC_AGENT_URL ?? "https://my-agent-pi-eight.vercel.app",
  );

module.exports = config;
