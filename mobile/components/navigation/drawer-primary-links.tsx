import {
  FolderKanbanIcon,
  HomeIcon,
  LibraryIcon,
  ListTodoIcon,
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

type OverviewRow = {
  readonly label: string;
  readonly page: HomeOverviewPage;
  readonly Icon: LucideIcon;
};

/** Primary destinations — map onto the home overview carousel. */
const OVERVIEW_ROWS: readonly OverviewRow[] = [
  { label: "Home", page: "today", Icon: HomeIcon },
  { label: "Projects", page: "projects", Icon: FolderKanbanIcon },
  { label: "Goals", page: "goals", Icon: TargetIcon },
  { label: "Tasks", page: "tasks", Icon: ListTodoIcon },
  { label: "Automations", page: "automations", Icon: ZapIcon },
  { label: "Library", page: "library", Icon: LibraryIcon },
  ...(FINANCES_ENABLED
    ? ([{ label: "Finances", page: "finances", Icon: WalletIcon }] as const)
    : []),
];

/** Home + primary drawer destinations (carousel pages on `/`). */
export function DrawerPrimaryLinks({
  onOpenOverviewPage,
}: {
  readonly onOpenOverviewPage: (page: HomeOverviewPage) => void;
}) {
  const pathname = usePathname();
  const { activeChatId } = useActiveChat();
  const { page: overviewPage } = useHomeOverview();
  const onHomePath = pathname === "/" || pathname === "";
  // Highlight from carousel index while on empty home (not mid-thread).
  const useCarouselSelection = onHomePath && activeChatId == null;

  return (
    <>
      {OVERVIEW_ROWS.map((row) => {
        const selected = useCarouselSelection
          ? overviewPage === row.page
          : false;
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
