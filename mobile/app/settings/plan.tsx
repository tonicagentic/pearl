import { PlanScreen } from "@/components/settings/plan-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function Plan() {
  return <RequireSignedIn><PlanScreen /></RequireSignedIn>;
}
