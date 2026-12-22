import { Redirect, router } from "expo-router";

import { SelfHostScreen } from "@/components/settings/self-host-screen";
import { isHostedLocked } from "@/src/eve-transport";
import { tabOwnedHref } from "@/src/tab-owned-href";

/**
 * Self-host / custom agent URL. Available signed-in (Settings) or signed-out
 * (intro). After connect or reset, return home so auth can re-run against the
 * active agent. Disabled when EXPO_PUBLIC_LOCK_HOSTED=1.
 */
export default function SelfHost() {
  if (isHostedLocked()) {
    return <Redirect href="/settings" />;
  }
  return (
    <SelfHostScreen
      onConnected={() => {
        router.replace(tabOwnedHref("/") as never);
      }}
      onUseHosted={() => {
        router.replace(tabOwnedHref("/") as never);
      }}
    />
  );
}
