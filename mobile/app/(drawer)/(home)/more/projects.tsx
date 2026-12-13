import { ProjectsScreen } from "@/components/projects/projects-screen";
import { overviewProjectHref } from "@/src/overview-ui";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Home-stack push from More → Projects (native back button). */
export default function MoreProjectsRoute() {
  return (
    <RequireSignedIn>
      <ProjectsScreen leading="back" projectHref={overviewProjectHref} />
    </RequireSignedIn>
  );
}
