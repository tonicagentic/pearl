import type { ReactNode } from "react";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { PearlIcon } from "@/components/pearl-icon";

/**
 * Legacy wrapper preserved without video playback. SignInScreen renders its
 * own clean themed layout directly.
 */
export function SignInGateReveal({
  children,
  showMark = true,
}: {
  readonly children: ReactNode;
  readonly showMark?: boolean;
}) {
  return (
    <View className="flex-1 bg-background">
      <SafeAreaView
        edges={showMark ? undefined : ["top", "left", "right"]}
        className={showMark ? "flex-1 pb-3" : "flex-1 pb-0"}
        pointerEvents="box-none"
      >
        {showMark ? (
          <View
            className="min-h-0 flex-1 items-center justify-center px-9"
            accessibilityRole="header"
          >
            <View
              accessible
              accessibilityLabel="Pearl"
              className="items-center justify-center"
            >
              <PearlIcon size={56} />
            </View>
          </View>
        ) : null}
        <View className={showMark ? undefined : "min-h-0 flex-1"}>
          {children}
        </View>
      </SafeAreaView>
    </View>
  );
}
