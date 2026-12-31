import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

type SurfaceModule = typeof import("./surface");

// Metro reports an error thrown while loading a module as fatal, even from
// `import()`, so an error boundary never sees it. Only requires nested inside
// another module's evaluation rethrow, which is why this runs at load time.
function loadSurface(): SurfaceModule | null {
  // OTA bundles can reach binaries built before expo-gl was linked.
  if (Platform.OS !== "web" && requireOptionalNativeModule("ExpoGL") == null) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- must run inside this module's evaluation
    return require("./surface") as SurfaceModule;
  } catch {
    return null;
  }
}

export default loadSurface();
