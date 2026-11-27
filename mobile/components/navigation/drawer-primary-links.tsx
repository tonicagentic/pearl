import {
  LibraryIcon,
  SquarePenIcon,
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

/** Primary destinations after New Chat. */
const PRIMARY_ROWS = [
  {
    label: "Automations",
    href: "/automations",
    Icon: ZapIcon,
  },
  {
    label: "Goals",
    href: "/goals",
    Icon: TargetIcon,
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

/** New Chat + primary drawer destinations. */
export function DrawerPrimaryLinks({
  onNewChat,
  onNavigate,
}: {
  readonly onNewChat: () => void;
  readonly onNavigate: (href: string) => void;
}) {
  const pathname = usePathname();
  const { activeChatId } = useActiveChat();
  // New Chat lights only on an empty home/chat session — not while a thread
  // is open, and not on Goals/Automations/… destinations.
  const newChatSelected =
    isDrawerHrefActive(pathname, "/") && activeChatId == null;

  return (
    <>
      <DrawerLinkRow
        label="New Chat"
        icon={SquarePenIcon}
        onPress={onNewChat}
        selected={newChatSelected}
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
