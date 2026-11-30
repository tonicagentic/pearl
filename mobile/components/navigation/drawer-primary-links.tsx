import {
  FolderKanbanIcon,
  HomeIcon,
  LibraryIcon,
  ListTodoIcon,
  TargetIcon,
  WalletIcon,
  ZapIcon,
} from "lucide-react-native";
import { usePathname } from "expo-router";

import {
  DrawerLinkRow,
  isDrawerHrefActive,
} from "@/components/navigation/drawer-rows";
import { useActiveChat } from "@/src/chat-context";

/** Primary destinations after Home. */
const PRIMARY_ROWS = [
  {
    label: "Workspaces",
    href: "/workspaces",
    Icon: FolderKanbanIcon,
  },
  {
    label: "Goals",
    href: "/goals",
    Icon: TargetIcon,
  },
  {
    label: "Tasks",
    href: "/tasks",
    Icon: ListTodoIcon,
  },
  {
    label: "Automations",
    href: "/automations",
    Icon: ZapIcon,
  },
  {
    label: "Library",
    href: "/library",
    Icon: LibraryIcon,
  },
  {
    label: "Finances",
    href: "/finances",
    Icon: WalletIcon,
  },
] as const;

/** Home + primary drawer destinations. */
export function DrawerPrimaryLinks({
  onHome,
  onNavigate,
}: {
  readonly onHome: () => void;
  readonly onNavigate: (href: string) => void;
}) {
  const pathname = usePathname();
  const { activeChatId } = useActiveChat();
  // Home lights only on an empty home/chat session — not while a thread
  // is open, and not on Automations/Library/… destinations.
  const homeSelected =
    isDrawerHrefActive(pathname, "/") && activeChatId == null;

  return (
    <>
      <DrawerLinkRow
        label="Home"
        icon={HomeIcon}
        onPress={onHome}
        selected={homeSelected}
      />
      {PRIMARY_ROWS.map((row) => (
        <DrawerLinkRow
          key={row.href}
          label={row.label}
          icon={row.Icon}
          onPress={() => onNavigate(row.href)}
          selected={isDrawerHrefActive(pathname, row.href)}
        />
      ))}
    </>
  );
}
