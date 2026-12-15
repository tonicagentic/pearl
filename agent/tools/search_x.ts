import { defineDynamic } from "eve/tools";
import { workProfile } from "../lib/work-mode.ts";
import searchX from "../subagents/updates/tools/search_x.ts";

export default defineDynamic(() => {
  const profile = workProfile.get();
  return profile?.inline && profile.mode === "updates" ? searchX : null;
});
