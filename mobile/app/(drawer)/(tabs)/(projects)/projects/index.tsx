import { ProjectsScreen } from "@/components/projects/projects-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function Projects() {
  return (
    <RequireSignedIn>
      <ProjectsScreen />
    </RequireSignedIn>
  );
}
