import { router } from "expo-router";

import { HomeMoreView } from "@/components/home/home-more-view";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { SettingsIcon } from "@/components/ui/icons";

export default function WorkspaceIndex() {
  return (
    <ScreenChrome
      title="Workspace"
      leading="drawer"
      wrapBody={false}
      actions={[
        {
          label: "Settings",
          systemImage: "gearshape",
          icon: SettingsIcon,
          onPress: () => router.push("/settings"),
        },
      ]}
    >
      <HomeMoreView />
    </ScreenChrome>
  );
}
