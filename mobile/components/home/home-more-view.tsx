import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import {
  BookOpenIcon,
  BotIcon,
  ChevronRightIcon,
  FolderKanbanIcon,
  LibraryIcon,
  ListTodoIcon,
  WalletIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

type MoreCard = {
  readonly label: string;
  readonly detail: string;
  readonly href: string;
  readonly Icon: LucideIcon;
};

const MORE_CARDS: readonly MoreCard[] = [
  {
    label: "Agents",
    detail: "Specialists and your project agents",
    href: "/agents",
    Icon: BotIcon,
  },
  {
    label: "Projects",
    detail: "Areas Pearl is helping you run",
    href: "/projects",
    Icon: FolderKanbanIcon,
  },
  {
    label: "Tasks",
    detail: "Due today and everything waiting",
    href: "/tasks",
    Icon: ListTodoIcon,
  },
  {
    label: "Automations",
    detail: "Work Pearl runs for you",
    href: "/automations",
    Icon: ZapIcon,
  },
  {
    label: "Library",
    detail: "Documents, files, and quotes",
    href: "/library",
    Icon: LibraryIcon,
  },
  {
    label: "Wiki",
    detail: "Personal docs Pearl can use",
    href: "/wiki",
    Icon: BookOpenIcon,
  },
  ...(FINANCES_ENABLED
    ? ([
        {
          label: "Finances",
          detail: "Accounts, spending, and bills",
          href: "/finances",
          Icon: WalletIcon,
        },
      ] as const)
    : []),
];

/** More tab: one card for each workspace that is not a home tab. */
export function HomeMoreView() {
  const headerHeight = useStableHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = headerHeight + 8;
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;

  return (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingTop: top,
        paddingBottom: bottom,
        paddingHorizontal: 20,
        gap: 12,
      }}
    >
      {MORE_CARDS.map((item) => (
        <Pressable
          key={item.href}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          onPress={() => router.navigate(item.href as never)}
          className="min-h-[88px] flex-row items-center gap-3.5 rounded-[20px] bg-card px-[18px] py-4 active:opacity-70"
        >
          <Icon as={item.Icon} size={22} className="text-foreground" />
          <View className="flex-1 gap-0.5">
            <Text variant="label">{item.label}</Text>
            <Text variant="secondary" tone="muted">
              {item.detail}
            </Text>
          </View>
          <Icon
            as={ChevronRightIcon}
            size={18}
            className="text-muted-foreground"
          />
        </Pressable>
      ))}
    </ScrollView>
  );
}
