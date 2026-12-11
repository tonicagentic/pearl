import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { PearlIntroPager } from "@/components/intro/pearl-intro-pager";
import { isHostedLocked } from "@/src/eve-transport";

/**
 * Settings → About Pearl. Hosts the swipeable intro; last panel offers
 * hosted continue (pop) or Self-host (push connect screen) when unlocked.
 */
export function AboutScreen() {
  const locked = isHostedLocked();

  return (
    <SafeAreaView
      className="flex-1 bg-background"
      edges={["left", "right", "bottom"]}
    >
      <PearlIntroPager
        compact
        continueLabel="Done"
        onContinueWithHost={() => router.back()}
        onSelfHost={
          locked ? undefined : () => router.push("/settings/self-host")
        }
      />
    </SafeAreaView>
  );
}
