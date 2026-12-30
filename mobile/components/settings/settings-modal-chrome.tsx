import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { View } from "react-native";
import { router, usePathname } from "expo-router";
import {
  ChevronLeftIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "@/components/ui/icons";

import { DrawerGlassButton } from "@/components/navigation/drawer-glass-button";
import { HEADER_CONTROL_SIZE } from "@/components/navigation/screen-chrome";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import { getPluginById } from "../../../lib/plugins/catalog";

const TITLE_BY_SEGMENT: Record<string, string> = {
  index: "Settings",
  account: "Account",
  data: "Data & Storage",
  appearance: "Appearance",
  character: "Customize Pearl",
  identity: "Identity",
  memory: "Memory",
  capabilities: "Capabilities",
  plugins: "Connections",
  email: "Email",
  calendar: "Calendar",
  reminders: "Apple Reminders",
  contacts: "Apple Contacts",
  models: "Models",
  "computer-use": "Computer Use",
  usage: "Usage",
  billing: "Billing",
  about: "About",
  "connected-agents": "Connected agents",
  "self-host": "Self-host",
  money: "Finances",
  chat: "Chat",
  answers: "Answers",
  drafting: "Drafting",
  research: "Research",
  visualize: "Visualize",
  design: "Design",
  analysis: "Analysis",
  storage: "Storage",
  plan: "Plan",
  shop: "Shop",
};

const MONEY_CHILD_TITLES: Record<string, string> = {
  "bank-feeds": "Connected banks",
  books: "Categorization",
  taxes: "Taxes",
  "chart-of-accounts": "Categories",
  merchants: "Merchants",
  "bank-rules": "Bank rules",
  tax: "Tax profile",
  entities: "Entities",
  homes: "Homes",
  vehicles: "Vehicles",
  insurance: "Insurance",
  lifestyle: "Lifestyle",
};

export type SettingsHeaderAction = {
  readonly icon: "plus";
  readonly accessibilityLabel: string;
  readonly testID?: string;
  readonly onPress: () => void;
};

type SettingsModalChromeValue = {
  readonly searchOpen: boolean;
  readonly setSearchOpen: (open: boolean) => void;
  readonly isIndex: boolean;
  readonly title: string;
  readonly setHeaderAction: (action: SettingsHeaderAction | null) => void;
};

const SettingsModalChromeContext =
  createContext<SettingsModalChromeValue | null>(null);

export function useSettingsModalChrome(): SettingsModalChromeValue {
  const value = useContext(SettingsModalChromeContext);
  if (!value) {
    throw new Error(
      "useSettingsModalChrome must be used inside SettingsModalChromeProvider",
    );
  }
  return value;
}

/** Optional for screens that may render outside the modal (tests). */
export function useSettingsModalChromeOptional(): SettingsModalChromeValue | null {
  return useContext(SettingsModalChromeContext);
}

export function SettingsModalChromeProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const pathname = usePathname();
  const [searchOpen, setSearchOpenRaw] = useState(false);
  const [headerAction, setHeaderActionRaw] =
    useState<SettingsHeaderAction | null>(null);

  const { isIndex, title } = useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    // /settings → index; /settings/account → account; /settings/plugins/x → plugins
    const settingsIdx = parts.indexOf("settings");
    const after =
      settingsIdx >= 0 ? parts.slice(settingsIdx + 1) : parts;
    const segment = after[0] ?? "index";
    const childSegment = after[1];
    const index = after.length === 0;
    const pluginLabel =
      segment === "plugins" && childSegment
        ? getPluginById(childSegment)?.label
        : undefined;
    const moneyChildLabel =
      segment === "money" && childSegment
        ? MONEY_CHILD_TITLES[childSegment]
        : undefined;
    const resolvedTitle =
      pluginLabel ??
      moneyChildLabel ??
      TITLE_BY_SEGMENT[segment] ??
      (segment.length > 0
        ? segment.charAt(0).toUpperCase() + segment.slice(1)
        : "Settings");
    return {
      isIndex: index,
      title: index ? "Settings" : resolvedTitle,
    };
  }, [pathname]);

  // Pathname-driven: settings index shows Close (dismiss modal); nested shows Back.
  // Do not use root-stack navigation index — that stays >0 while the modal is open.
  const canGoBack = !isIndex;

  const setSearchOpen = useCallback((open: boolean) => {
    setSearchOpenRaw(open);
  }, []);

  const setHeaderAction = useCallback((action: SettingsHeaderAction | null) => {
    setHeaderActionRaw(action);
  }, []);

  // Leaving the index closes search.
  const value = useMemo(
    () => ({
      searchOpen: isIndex ? searchOpen : false,
      setSearchOpen,
      isIndex,
      title,
      setHeaderAction,
    }),
    [isIndex, searchOpen, setSearchOpen, title, setHeaderAction],
  );

  return (
    <SettingsModalChromeContext.Provider value={value}>
      <View className="flex-1">
        <SettingsModalHeader
          title={title}
          canGoBack={canGoBack}
          isIndex={isIndex}
          searchOpen={value.searchOpen}
          onToggleSearch={() => setSearchOpen(!value.searchOpen)}
          headerAction={isIndex ? null : headerAction}
        />
        <View className="flex-1">{children}</View>
      </View>
    </SettingsModalChromeContext.Provider>
  );
}

function SettingsModalHeader({
  title,
  canGoBack,
  isIndex,
  searchOpen,
  onToggleSearch,
  headerAction,
}: {
  readonly title: string;
  readonly canGoBack: boolean;
  readonly isIndex: boolean;
  readonly searchOpen: boolean;
  readonly onToggleSearch: () => void;
  readonly headerAction: SettingsHeaderAction | null;
}) {
  // Page sheet already clears the status bar; keep a small pad under the grabber.
  const backgroundColor = usePearlScreenBackground();

  const onLeading = () => {
    if (canGoBack) {
      if (router.canGoBack()) {
        router.back();
        return;
      }
      router.replace("/settings");
      return;
    }
    try {
      if (router.canDismiss()) {
        router.dismiss();
        return;
      }
    } catch {
      // fall through
    }
    try {
      if (router.canDismiss()) {
        router.dismissAll();
        return;
      }
    } catch {
      // fall through
    }
    if (router.canGoBack()) {
      router.back();
    }
  };

  return (
    <View className="pb-2 pt-3" style={{ backgroundColor }}>
      <View className="h-11 flex-row items-center gap-3 px-4">
        <DrawerGlassButton
          testID={canGoBack ? "e2e-settings-back" : "e2e-close-settings"}
          accessibilityLabel={canGoBack ? "Back" : "Close settings"}
          onPress={onLeading}
        >
          <Icon
            as={canGoBack ? ChevronLeftIcon : XIcon}
            className="size-5 text-foreground"
          />
        </DrawerGlassButton>

        <Text
          variant="label"
          weight="semibold"
          numberOfLines={1}
          className="flex-1 text-center"
        >
          {title}
        </Text>

        {isIndex ? (
          <DrawerGlassButton
            accessibilityLabel={searchOpen ? "Close search" : "Search settings"}
            onPress={onToggleSearch}
          >
            <Icon
              as={searchOpen ? XIcon : SearchIcon}
              className="size-4 text-foreground"
            />
          </DrawerGlassButton>
        ) : headerAction ? (
          <DrawerGlassButton
            testID={headerAction.testID}
            accessibilityLabel={headerAction.accessibilityLabel}
            onPress={headerAction.onPress}
          >
            <Icon as={PlusIcon} className="size-5 text-foreground" />
          </DrawerGlassButton>
        ) : (
          <View
            style={{
              width: HEADER_CONTROL_SIZE,
              height: HEADER_CONTROL_SIZE,
            }}
          />
        )}
      </View>
    </View>
  );
}
