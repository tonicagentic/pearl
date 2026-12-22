import { Redirect } from "expo-router";
import { tabOwnedHref } from "@/src/tab-owned-href";

/** Legacy deep link: reusable user instructions now live in Wiki. */
export default function Skills() {
  return <Redirect href={tabOwnedHref("/wiki") as never} />;
}
