import { View } from "react-native";
import { useCSSVariable } from "uniwind";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";

type ObserveErrorFallbackProps = {
  readonly resetError: () => void;
};

/**
 * Full-screen fallback when Expo Observe catches a render error at the root.
 *
 * ObserveRoot sits above SafeAreaProvider in app/_layout.tsx, so this fallback
 * must not depend on SafeAreaView/SafeAreaContext (which collapses without a
 * provider and clips the title off-screen).
 */
export function ObserveErrorFallback({ resetError }: ObserveErrorFallbackProps) {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: backgroundColor ?? "#F7F7F8",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 24,
        gap: 12,
      }}
    >
      <Text variant="display" className="text-center tracking-tight">
        Something went wrong
      </Text>
      <Text variant="body" tone="muted" className="mb-2 text-center leading-[22px]">
        Pearl hit an unexpected error. You can try again without losing your
        account.
      </Text>
      <Button label="Try again" onPress={resetError} />
    </View>
  );
}
