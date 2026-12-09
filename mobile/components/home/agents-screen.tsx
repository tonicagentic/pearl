import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { AgentsHubBody } from "@/components/home/agents-hub-body";

/** Drawer Agents route: durable agents list + suggested catalog + create. */
export function AgentsScreen() {
  return (
    <ScreenChrome title="Agents" leading="drawer" wrapBody={false}>
      <AgentsHubBody scrollable />
    </ScreenChrome>
  );
}
