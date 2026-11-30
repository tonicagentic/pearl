import { View } from "react-native";

import { ActivityUpdatesSection } from "@/components/activity-updates-section";
import type {
  GoalProgressStatus,
  ProjectUpdateDto,
} from "@/src/updates-client";

export function GoalUpdatesTab({
  updates,
  onPost,
}: {
  readonly updates: readonly ProjectUpdateDto[];
  readonly onPost: (
    body: string,
    progressStatus?: GoalProgressStatus | null,
  ) => Promise<void>;
}) {
  return (
    <View className="flex-1 px-5 pt-3">
      <ActivityUpdatesSection
        updates={updates}
        onPost={onPost}
        allowProgressStatus
      />
    </View>
  );
}
