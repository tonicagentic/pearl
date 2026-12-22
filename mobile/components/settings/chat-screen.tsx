import { View } from "react-native";
import { useRouter } from "expo-router";
import {
  ClipboardListIcon,
  FileSearchIcon,
  MessageCircleIcon,
  MessageCircleQuestionIcon,
  PenLineIcon,
} from "@/components/ui/icons";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Icon } from "@/components/ui/icon";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";

/**
 * Settings → Chat index: everyday chat capabilities (answers, plan, drafting,
 * analysis) that used to be separate Think rows.
 */
export function ChatScreen() {
  const router = useRouter();

  return (
    <SheetScaffold>
      <View className="gap-1 px-1 pb-2">
        <View className="mb-2 flex-row items-center gap-2">
          <Icon as={MessageCircleIcon} className="size-5 text-foreground" />
          <Text variant="body" weight="semibold">
            Chat
          </Text>
        </View>
        <Text variant="secondary" tone="muted">
          Answers, plan, drafting, and analysis.
        </Text>
      </View>

      <SettingsCard>
        <SettingsRow
          icon={
            <Icon
              as={MessageCircleQuestionIcon}
              className="size-5 text-foreground"
            />
          }
          label="Answers"
          detail="Web and connected accounts"
          onPress={() => router.push("/settings/answers")}
          showSeparator
        />
        <SettingsRow
          icon={
            <Icon as={ClipboardListIcon} className="size-5 text-foreground" />
          }
          label="Personal details"
          detail="Preferences and sizes"
          onPress={() => router.push("/settings/account")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={PenLineIcon} className="size-5 text-foreground" />}
          label="Drafting"
          detail="Writing and style"
          onPress={() => router.push("/settings/drafting")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={FileSearchIcon} className="size-5 text-foreground" />}
          label="Analysis"
          detail="PDF, images, tables, text"
          onPress={() => router.push("/settings/analysis")}
        />
      </SettingsCard>
    </SheetScaffold>
  );
}
