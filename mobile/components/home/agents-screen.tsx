import { PlusIcon } from "@/components/ui/icons";

import { AgentsHubBody } from "@/components/home/agents-hub-body";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { openAgentsAddSheet } from "@/src/agents-add-sheet";

const ADD_ACTIONS: readonly ScreenChromeAction[] = [
  {
    label: "Add agent",
    systemImage: "plus",
    icon: PlusIcon,
    onPress: openAgentsAddSheet,
  },
];

/** Drawer Agents route: specialists + your agents; Add opens the create sheet. */
export function AgentsScreen() {
  return (
    <ScreenChrome
      title="Agents"
      leading="drawer"
      wrapBody={false}
      actions={ADD_ACTIONS}
    >
      <AgentsHubBody scrollable showAddFab={false} />
    </ScreenChrome>
  );
}
