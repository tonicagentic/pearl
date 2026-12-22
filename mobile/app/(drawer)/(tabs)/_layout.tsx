import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";

import { HOME_OVERVIEW_PAGES } from "@/components/home/home-overview-pages";
import { PersistentTabBar } from "@/components/home/home-tab-bar";
import { DrawerOpenSync } from "@/components/navigation/drawer-context";
import { DrawerRootSwipeSync } from "@/components/navigation/drawer-root-swipe-sync";
import { DrawerScene } from "@/components/navigation/drawer-scene";

export const unstable_settings = {
  anchor: "(home)",
};

function renderTabBar(props: BottomTabBarProps) {
  return <PersistentTabBar {...props} />;
}

// Keep native pushes inside each stack. A hidden UITabBarController still
// crossfades entire stacks (including their glass toolbars) on iOS.
export default function AppTabsLayout() {
  return (
    <DrawerScene>
      <DrawerOpenSync />
      <DrawerRootSwipeSync />
      <Tabs
        backBehavior="initialRoute"
        tabBar={renderTabBar}
        screenOptions={{ headerShown: false, animation: "none", lazy: false }}
      >
        {HOME_OVERVIEW_PAGES.map(({ group, label }) => (
          <Tabs.Screen key={group} name={group} options={{ title: label }} />
        ))}
      </Tabs>
    </DrawerScene>
  );
}
