import {
  BookOpenIcon,
  BotIcon,
  FolderKanbanIcon,
  HomeIcon,
  LibraryIcon,
  ListTodoIcon,
  NewspaperIcon,
  TargetIcon,
  WalletIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react-native";
import { usePathname } from "expo-router";

import {
  setHomeOverviewPage,
  useHomeOverview,
} from "@/components/home/home-overview-context";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { DrawerLinkRow } from "@/components/navigation/drawer-rows";
import { useActiveChat } from "@/src/chat-context";
import { FINANCES_ENABLED } from "@/src/feature-flags";

type TabRow = {
  readonly kind: "tab";
  readonly label: string;
  readonly page: HomeOverviewPage;
  readonly Icon: LucideIcon;
};

type RouteRow = {
  readonly kind: "route";
  readonly label: string;
  readonly href: string;
  readonly Icon: LucideIcon;
};

type DrawerRow = TabRow | RouteRow;

/** Home tabs, then the destinations that live under More. */
const ROWS: readonly DrawerRow[] = [
  { kind: "tab", label: "Home", page: "chat", Icon: HomeIcon },
  { kind: "tab", label: "Feed", page: "feed", Icon: NewspaperIcon },
  { kind: "tab", label: "Goals", page: "goals", Icon: TargetIcon },
  {
    kind: "route",
    label: "Agents",
    href: "/agents",
    Icon: BotIcon,
  },
  { kind: "route", label: "Projects", href: "/projects", Icon: FolderKanbanIcon },
  { kind: "route", label: "Tasks", href: "/tasks", Icon: ListTodoIcon },
  { kind: "route", label: "Automations", href: "/automations", Icon: ZapIcon },
  { kind: "route", label: "Library", href: "/library", Icon: LibraryIcon },
  { kind: "route", label: "Wiki", href: "/wiki", Icon: BookOpenIcon },
  ...(FINANCES_ENABLED
    ? ([
        {
          kind: "route",
          label: "Finances",
          href: "/finances",
          Icon: WalletIcon,
        },
      ] as const)
    : []),
];

/** Home tabs plus the rest of the workspace. */
export function DrawerPrimaryLinks({
  onOpenOverviewPage,
  onOpenRoute,
}: {
  readonly onOpenOverviewPage: (page: HomeOverviewPage) => void;
  readonly onOpenRoute: (href: string) => void;
}) {
  const pathname = usePathname();
  const { activeChatId } = useActiveChat();
  const { page: overviewPage } = useHomeOverview();
  const onHomePath = pathname === "/" || pathname === "";
  const useTabSelection = onHomePath && activeChatId == null;

  return (
    <>
      {ROWS.map((row) => {
        if (row.kind === "route") {
          return (
            <DrawerLinkRow
              key={row.href}
              label={row.label}
              icon={row.Icon}
              onPress={() => onOpenRoute(row.href)}
              selected={false}
            />
          );
        }
        const selected = useTabSelection && overviewPage === row.page;
        return (
          <DrawerLinkRow
            key={row.page}
            label={row.label}
            icon={row.Icon}
            onPress={() => onOpenOverviewPage(row.page)}
            selected={selected}
          />
        );
      })}
    </>
  );
}

/** Imperative jump used by drawer panel (store + callers). */
export function jumpHomeOverviewPage(page: HomeOverviewPage): void {
  setHomeOverviewPage(page, "tap");
}
