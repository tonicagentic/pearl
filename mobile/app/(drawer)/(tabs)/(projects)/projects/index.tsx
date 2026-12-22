import { ProjectsScreen } from "@/components/projects/projects-screen";
import { RequireSignedIn } from "@/src/require-signed-in";
import { overviewProjectHref } from "@/src/overview-ui";

export default function Projects() {
  return (
    <RequireSignedIn>
      <ProjectsScreen projectHref={overviewProjectHref} />
    </RequireSignedIn>
  );
}
