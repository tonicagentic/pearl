import type { ReactNode } from "react";
import { PostHogMaskView } from "posthog-react-native";

export function PearlSensitiveMask({
  children,
}: {
  readonly children: ReactNode;
}) {
  return <PostHogMaskView style={{ flex: 1 }}>{children}</PostHogMaskView>;
}
