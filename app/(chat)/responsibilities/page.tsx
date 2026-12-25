import { redirect } from "next/navigation";

/** @deprecated Use `/routines`. */
export default function ResponsibilitiesRedirectPage() {
  redirect("/routines");
}
