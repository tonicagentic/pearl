import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import {
  BookOpenIcon,
  ChevronRightIcon,
  FolderKanbanIcon,
  LibraryIcon,
  ListTodoIcon,
  WalletIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import {
  HOME_TAB_BAR_FADE,
  homeTabBarHeight,
} from "@/components/home/home-tab-bar";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { FINANCES_ENABLED } from "@/src/feature-flags";

type MoreCard = {
  readonly label: string;
  readonly detail: string;
  readonly href: string;
  readonly Icon: LucideIcon;
};

const MORE_CARDS: readonly MoreCard[] = [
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
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const top = headerHeight > 0 ? headerHeight + 8 : insets.top + 52;
  const bottom = homeTabBarHeight(insets.bottom) + HOME_TAB_BAR_FADE + 16;
  const card =
    (useCSSVariable("--color-card") as string | undefined) ?? "#212020";
  const muted =
    (useCSSVariable("--color-muted-foreground") as string | undefined) ??
    "#8e8e93";

  return (
    <View
      style={{
        flex: 1,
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
          style={({ pressed }) => [
            {
              backgroundColor: card,
              borderRadius: 20,
              minHeight: 88,
              paddingHorizontal: 18,
              paddingVertical: 16,
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Icon as={item.Icon} size={22} className="text-foreground" />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="label">{item.label}</Text>
            <Text variant="secondary" style={{ color: muted }}>
              {item.detail}
            </Text>
          </View>
          <Icon as={ChevronRightIcon} size={18} color={muted} />
        </Pressable>
      ))}
    </View>
  );
}
