import { useWindowDimensions, View } from "react-native";
import { Drawer } from "expo-router/drawer";

import { DrawerPanel } from "@/components/navigation/drawer-panel";
import { usePearlDrawerState } from "@/components/navigation/drawer-context";
import { usePearlDrawerBackground } from "@/src/navigation-theme";
import { ObserveInteractiveMarker } from "@/src/observe";

/** Prefer Home when the drawer has no deeper path to restore. */
export const unstable_settings = {
  anchor: "(tabs)",
};

const MAX_PANEL_WIDTH = 320;

/**
 * Reads swipe lock from PearlDrawerProvider (set by nested stack screens
 * via useLockDrawerSwipeOnStackBack) so the Drawer re-renders with the
 * gesture actually disabled — setOptions alone was not reliable here.
 */
function PearlDrawerNavigator() {
  const { width: windowWidth } = useWindowDimensions();
  const panelWidth = Math.min(MAX_PANEL_WIDTH, Math.round(windowWidth * 0.82));
  const drawerBackground = usePearlDrawerBackground();
  const { swipeEnabled, swipeEdgeFullWidth } = usePearlDrawerState();

  return (
    <Drawer
      backBehavior="initialRoute"
      drawerContent={(props) => (
        <DrawerPanel navigation={props.navigation} />
      )}
      screenOptions={{
        headerShown: false,
        drawerType: "back",
        overlayColor: "transparent",
        swipeEnabled,
        // Tab-root overviews use the full scene; elsewhere keep a narrow edge
        // so stack back and horizontal lists win. Zero while a stack can go back.
        swipeEdgeWidth: swipeEnabled
          ? swipeEdgeFullWidth
            ? windowWidth
            : 36
          : 0,
        drawerStyle: {
          width: panelWidth,
          backgroundColor: drawerBackground,
        },
        sceneStyle: {
          backgroundColor: "transparent",
        },
      }}
    >
      <Drawer.Screen
        name="(tabs)"
        options={{
          title: "",
          headerShown: false,
          drawerItemStyle: { display: "none" },
        }}
      />
    </Drawer>
  );
}

/**
 * Primary app destinations live in route-backed tabs inside this drawer.
 * Custom panel content + drawerType "back" keeps the ChatGPT-style reveal;
 * each tab owns its native detail stack. Settings is a
 * root fullScreenModal so it can overlay an open drawer.
 * Drawer header stays off — nested stacks own native Liquid Glass chrome.
 */
export default function DrawerLayout() {
  const drawerBackground = usePearlDrawerBackground();

  return (
    <>
      <ObserveInteractiveMarker />
      {/* Drawer color sits behind the scene so the scaled card's margin
          and rounded corners reveal it instead of the page fill.
          DrawerOpenSync lives under (tabs)/_layout so useDrawerStatus is valid. */}
      <View style={{ flex: 1, backgroundColor: drawerBackground }}>
        <PearlDrawerNavigator />
      </View>
    </>
  );
}
