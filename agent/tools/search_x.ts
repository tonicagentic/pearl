import { defineDynamic } from "eve/tools";
import { toolsAvailable } from "../lib/lane-state.ts";
import { workProfile } from "../lib/work-mode.ts";
import searchX from "../lib/updates/search_x.ts";

const deferred = { ...searchX, deferred: true };

export default defineDynamic(() => {
  const profile = workProfile.get();
  if (profile?.fileTurnId || !toolsAvailable()) return null;
  return profile?.mode === "updates" ? searchX : deferred;
});
