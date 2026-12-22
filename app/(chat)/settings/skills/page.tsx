import { redirect } from "next/navigation";

/** Legacy deep link: reusable user instructions now live in Wiki. */
export default function SkillsPage() {
  redirect("/wiki");
}
