import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Platform, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  BellIcon,
  BotIcon,
  Building2Icon,
  CalendarIcon,
  Code2Icon,
  CoinsIcon,
  IdCardIcon,
  LandmarkIcon,
  Link2Icon,
  ListChecksIcon,
  ListTreeIcon,
  LogOutIcon,
  MailIcon,
  MoonIcon,
  NotebookPenIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UsersIcon,
  WalletIcon,
  WrenchIcon,
} from "lucide-react-native";

import { SearchDock } from "@/components/search/search-dock";
import { useSettingsModalChromeOptional } from "@/components/settings/settings-modal-chrome";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { getAppVersionDetail } from "@/src/app-version";
import { fetchAppleSyncStatus } from "@/src/apple-sync";
import { useAuth } from "@/src/auth";
import { initials } from "@/src/initials";
import { fetchBillingStatus } from "@/src/billing-client";
import {
  CAPABILITIES_ENABLED,
  CODER_SETTINGS_ENABLED,
  FINANCES_ENABLED,
  GMAIL_ENABLED,
  MODELS_ENABLED,
} from "@/src/feature-flags";
import { openWebUrlExternally } from "@/src/open-web-url";
import {
  getPushPermissionStatus,
  requestPushNotificationPermission,
} from "@/src/push-notifications";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

const PRIVACY_URL = "https://pearl.diy/privacy";
const TERMS_URL = "https://pearl.diy/terms";
import { listMailboxes } from "@/src/mailboxes-client";
import { fetchCapabilities } from "@/src/capabilities-client";
import { fetchMemories } from "@/src/memory-client";
import {
  COMPOSER_MODELS,
  getModelSelection,
  subscribeModelSelection,
} from "@/src/model-selection";
import {
  getThemePreference,
  subscribeThemePreference,
  themePreferenceLabel,
} from "@/src/theme-preference";
import { fetchUsageSummary, formatSpendCents } from "@/src/usage-client";
import { useStackSearch } from "@/src/use-stack-search";

export function SettingsScreen() {
  const { viewerEmail, viewerName, signOut } = useAuth();
  const search = useStackSearch();
  const chrome = useSettingsModalChromeOptional();
  const searchOpen = chrome?.searchOpen ?? false;
  useEffect(() => {
    if (!searchOpen) search.setQueryText("");
    // Only react to chrome open/close — not search identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [searchOpen]);
  const selectedKey = useSyncExternalStore(
    subscribeModelSelection,
    getModelSelection,
    getModelSelection,
  );
  const themePreference = useSyncExternalStore(
    subscribeThemePreference,
    getThemePreference,
    getThemePreference,
  );
  const themeDetail = themePreferenceLabel(themePreference);
  const selectedLabel =
    COMPOSER_MODELS.find((model) => model.key === selectedKey)?.label ??
    selectedKey;
  const [pushStatus, setPushStatus] = useState<
    "granted" | "denied" | "undetermined" | "loading"
  >("loading");
  const [pushPending, setPushPending] = useState(false);

  const memoriesQuery = useQuery({
    queryKey: queryKeys.memories,
    queryFn: fetchMemories,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const capabilitiesQuery = useQuery({
    queryKey: queryKeys.capabilities,
    queryFn: () => fetchCapabilities(false),
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: CAPABILITIES_ENABLED,
  });
  const mailboxesQuery = useQuery({
    queryKey: queryKeys.mailboxes,
    queryFn: listMailboxes,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: GMAIL_ENABLED,
  });
  const isIos = Platform.OS === "ios";
  const appleSyncQuery = useQuery({
    queryKey: queryKeys.appleSyncStatus,
    queryFn: fetchAppleSyncStatus,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: isIos,
  });
  const usageQuery = useQuery({
    queryKey: queryKeys.usageSummary,
    queryFn: () => fetchUsageSummary(),
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void getPushPermissionStatus().then((status) => {
        if (!cancelled) setPushStatus(status);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const memoryDetail = memoriesQuery.data
    ? memoryCountLabel(memoriesQuery.data.entries.length)
    : "Facts Pearl keeps";
  const capabilitiesDetail = capabilitiesQuery.data
    ? capabilitiesQuery.data.length === 0
      ? "What you can sell"
      : capabilitiesQuery.data.length === 1
        ? "1 capability"
        : `${String(capabilitiesQuery.data.length)} capabilities`
    : "What you can sell";
  const mailboxCount = mailboxesQuery.data
    ? mailboxesQuery.data.filter((item) => item.status === "connected").length
    : null;
  const usageDetail = (() => {
    const summary = usageQuery.data;
    if (!summary) return "Spend by period";
    const latest = summary.periods[0];
    return latest
      ? `${formatSpendCents(latest.totalCents)} this period`
      : "No usage yet";
  })();

  const emailDetail =
    mailboxCount == null
      ? "Gmail accounts"
      : mailboxCount === 0
        ? "None connected"
        : `${mailboxCount} connected`;

  const appleSources = appleSyncQuery.data?.sources ?? null;
  const appleCalendarDetail = appleSources?.calendar.enabled
    ? `Synced · ${appleSources.calendar.itemCount} event${appleSources.calendar.itemCount === 1 ? "" : "s"}`
    : "Not connected";
  const appleRemindersDetail = appleSources?.reminders.enabled
    ? `Synced · ${appleSources.reminders.itemCount} reminder${appleSources.reminders.itemCount === 1 ? "" : "s"}`
    : "Not connected";
  const appleContactsDetail = appleSources?.contacts.enabled
    ? `Synced · ${appleSources.contacts.itemCount} contact${appleSources.contacts.itemCount === 1 ? "" : "s"}`
    : "Not connected";
  const calendarDetail = appleSources?.calendar.enabled
    ? "Google & Apple Calendar"
    : "Google & iPhone calendars";
  const confirmSignOut = () => {
    const complete = () => {
      // Clear session first, then dismiss the settings page sheet so a
      // later Open Settings isn't a no-op push onto a stuck modal route.
      signOut();
      try {
        if (router.canDismiss()) {
          router.dismissAll();
        }
      } catch {
        // ignore — Protected redirect still sends us to sign-in
      }
    };
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm("Sign out of Pearl?")) {
        complete();
      }
      return;
    }
    Alert.alert("Sign out of Pearl?", "You can sign in again to access your chats.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: complete },
    ]);
  };

  const accountHeading = accountTitle(viewerName, viewerEmail);
  const showAccount = search.matches(
    "Account",
    accountHeading,
    viewerName,
    viewerEmail,
  );
  const showIdentity = search.matches(
    "Identity",
    "Profile",
    "Bio",
    "Preferences",
  );
  const showAppearance = search.matches(
    "Appearance",
    "Theme",
    "System",
    "Light",
    "Dark",
    themeDetail,
  );
  const showEmail =
    GMAIL_ENABLED && search.matches("Email", emailDetail);
  const showCalendar = search.matches(
    "Calendar",
    "Google Calendar",
    "Events",
    calendarDetail,
  );
  const showAppleCalendar =
    isIos &&
    search.matches("Apple Calendar", "iPhone Calendar", "Events", appleCalendarDetail);
  const showAppleReminders =
    isIos &&
    search.matches("Apple Reminders", "iPhone Reminders", "Tasks", appleRemindersDetail);
  const showAppleContacts =
    isIos &&
    search.matches("Apple Contacts", "iPhone Contacts", "Address book", appleContactsDetail);
  const showConnections = search.matches(
    "Connections",
    "Plugins",
    "Integrations",
    "OAuth",
    "GitHub",
    "Google",
  );
  const showBanking = search.matches(
    "Banking",
    "Bank feeds",
    "Plaid",
    "Money",
    "Finances",
  );
  const showBooks = search.matches(
    "Books",
    "Chart of accounts",
    "Merchants",
    "Bank rules",
    "Money",
    "Finances",
  );
  const showMoneyTax = search.matches(
    "Tax",
    "Tax profile",
    "Entities",
    "Money",
    "Finances",
  );
  const showCoder =
    CODER_SETTINGS_ENABLED &&
    search.matches("Coder", "Build, PR, deploy");
  const showModels =
    MODELS_ENABLED && search.matches("Models", selectedLabel);
  const showMemory = search.matches("Memory", memoryDetail);
  const showCapabilities =
    CAPABILITIES_ENABLED &&
    search.matches(
      "Capabilities",
      capabilitiesDetail,
      "sell",
      "product",
      "service",
    );
  const showSkills = search.matches("Skills", "Instructions", "Workflows");
  const showConnectedAgents = search.matches(
    "Connected agents",
    "Remote",
    "CLI",
    "MCP",
  );
  const showUsage = search.matches("Usage", usageDetail);
  const showActivity = search.matches(
    "Activity",
    "Audit",
    "Actions",
    "Approvals",
    "Log",
  );
  const showSignOut = search.matches("Sign out");
  const showNotifications = search.matches(
    "Notifications",
    "Enable",
    "push",
    "alerts",
  );

  const showAccountSection =
    showAccount ||
    showIdentity ||
    showAppearance ||
    showEmail ||
    showCalendar ||
    showConnections ||
    showNotifications;
  const showAppleSection =
    isIos && (showAppleCalendar || showAppleReminders || showAppleContacts);
  const showMoneySection =
    FINANCES_ENABLED &&
    (showBanking || showBooks || showMoneyTax);
  const showMake = showCoder;
  const showAgent =
    showModels ||
    showMemory ||
    showSkills ||
    showConnectedAgents ||
    showCapabilities;
  const showUsageSection =
    showUsage || showActivity || search.matches("Billing");

  return (
    <View style={{ flex: 1 }}>
      <SheetScaffold footer={searchOpen ? <View style={{ height: 72 }} /> : null}>
        {showAccountSection ? (
          <Section title="Account">
            {showAccount ? (
              <AccountRow
                name={viewerName}
                email={viewerEmail}
                onPress={() => router.push("/settings/account")}
                showSeparator={
                  showIdentity ||
                  showAppearance ||
                  showEmail ||
                  showCalendar ||
                  showConnections ||
                  showNotifications
                }
              />
            ) : null}
            {showIdentity ? (
              <SettingsRow
                icon={<Icon as={IdCardIcon} className="size-5 text-foreground" />}
                label="Identity"
                detail="Display name and birthday"
                onPress={() => router.push("/settings/identity")}
                showSeparator={
                  showAppearance ||
                  showEmail ||
                  showCalendar ||
                  showConnections ||
                  showNotifications
                }
              />
            ) : null}
            {showAppearance ? (
              <SettingsRow
                icon={<Icon as={MoonIcon} className="size-5 text-foreground" />}
                label="Appearance"
                detail={themeDetail}
                onPress={() => router.push("/settings/appearance")}
                showSeparator={
                  showEmail || showCalendar || showConnections || showNotifications
                }
              />
            ) : null}
            {showEmail ? (
              <SettingsRow
                icon={<Icon as={MailIcon} className="size-5 text-foreground" />}
                label="Email"
                detail={emailDetail}
                onPress={() => router.push("/settings/email")}
                showSeparator={showCalendar || showConnections || showNotifications}
              />
            ) : null}
            {showCalendar ? (
              <SettingsRow
                icon={<Icon as={CalendarIcon} className="size-5 text-foreground" />}
                label="Calendar"
                detail={calendarDetail}
                onPress={() => router.push("/settings/calendar")}
                showSeparator={showConnections || showNotifications}
              />
            ) : null}
            {showConnections ? (
              <SettingsRow
                icon={<Icon as={Link2Icon} className="size-5 text-foreground" />}
                label="Connections"
                detail="Plugins and linked accounts"
                onPress={() => router.push("/settings/plugins")}
                showSeparator={showNotifications}
              />
            ) : null}
            {showNotifications ? (
              <SettingsRow
                icon={
                  <Icon as={BellIcon} className="size-5 text-foreground" />
                }
                label="Notifications"
                detail={
                  pushStatus === "granted"
                    ? "On"
                    : pushStatus === "denied"
                      ? "Off — enable in Settings"
                      : pushPending
                        ? "Enabling…"
                        : "Enable"
                }
                onPress={() => {
                  if (pushStatus === "granted" || pushPending) return;
                  if (pushStatus === "denied") {
                    Alert.alert(
                      "Notifications are off",
                      "Enable Pearl notifications in iOS Settings → Pearl.",
                    );
                    return;
                  }
                  setPushPending(true);
                  void requestPushNotificationPermission()
                    .then((next) => setPushStatus(next))
                    .finally(() => setPushPending(false));
                }}
              />
            ) : null}
          </Section>
        ) : null}

        {showAppleSection ? (
          <Section title="Apple on this iPhone">
            {showAppleCalendar ? (
              <SettingsRow
                icon={
                  <Icon as={CalendarIcon} className="size-5 text-foreground" />
                }
                label="Apple Calendar"
                detail={appleCalendarDetail}
                onPress={() => router.push("/settings/calendar")}
                showSeparator={showAppleReminders || showAppleContacts}
              />
            ) : null}
            {showAppleReminders ? (
              <SettingsRow
                icon={
                  <Icon as={ListChecksIcon} className="size-5 text-foreground" />
                }
                label="Apple Reminders"
                detail={appleRemindersDetail}
                onPress={() => router.push("/settings/reminders")}
                showSeparator={showAppleContacts}
              />
            ) : null}
            {showAppleContacts ? (
              <SettingsRow
                icon={<Icon as={UsersIcon} className="size-5 text-foreground" />}
                label="Apple Contacts"
                detail={appleContactsDetail}
                onPress={() => router.push("/settings/contacts")}
              />
            ) : null}
          </Section>
        ) : null}

        {showMoneySection ? (
          <Section title="Money">
            {showBanking ? (
              <SettingsRow
                icon={
                  <Icon as={LandmarkIcon} className="size-5 text-foreground" />
                }
                label="Banking"
                detail="Plaid and linked accounts"
                onPress={() => router.push("/settings/money/bank-feeds")}
                showSeparator={showBooks || showMoneyTax}
              />
            ) : null}
            {showBooks ? (
              <SettingsRow
                icon={
                  <Icon as={ListTreeIcon} className="size-5 text-foreground" />
                }
                label="Books"
                detail="Chart of accounts, merchants, rules"
                onPress={() => router.push("/settings/money/books")}
                showSeparator={showMoneyTax}
              />
            ) : null}
            {showMoneyTax ? (
              <SettingsRow
                icon={
                  <Icon as={Building2Icon} className="size-5 text-foreground" />
                }
                label="Tax"
                detail="Filing profile and entities"
                onPress={() => router.push("/settings/money/taxes")}
              />
            ) : null}
          </Section>
        ) : null}

        {showMake ? (
          <Section title="Make">
            {showCoder ? (
              <SettingsRow
                icon={
                  <Icon as={Code2Icon} className="size-5 text-foreground" />
                }
                label="Coder"
                detail="Build, PR, deploy"
                onPress={() => router.push("/settings/plugins/coder")}
              />
            ) : null}
          </Section>
        ) : null}

        {showAgent ? (
          <Section title="Agent">
            {showModels ? (
              <SettingsRow
                icon={
                  <Icon as={SparklesIcon} className="size-5 text-foreground" />
                }
                label="Models"
                detail={selectedLabel}
                onPress={() => router.push("/settings/models")}
                showSeparator={
                  showMemory ||
                  showSkills ||
                  showConnectedAgents ||
                  showCapabilities
                }
              />
            ) : null}
            {showMemory ? (
              <SettingsRow
                icon={
                  <Icon as={NotebookPenIcon} className="size-5 text-foreground" />
                }
                label="Memory"
                detail={memoryDetail}
                onPress={() => router.push("/settings/memory")}
                showSeparator={
                  showSkills || showConnectedAgents || showCapabilities
                }
              />
            ) : null}
            {showSkills ? (
              <SettingsRow
                icon={<Icon as={WrenchIcon} className="size-5 text-foreground" />}
                label="Skills"
                detail="Reusable instructions"
                onPress={() => router.push("/settings/skills")}
                showSeparator={showConnectedAgents || showCapabilities}
              />
            ) : null}
            {showConnectedAgents ? (
              <SettingsRow
                icon={<Icon as={BotIcon} className="size-5 text-foreground" />}
                label="Connected agents"
                detail="Remote machines and CLI"
                onPress={() => router.push("/settings/connected-agents")}
                showSeparator={showCapabilities}
              />
            ) : null}
            {showCapabilities ? (
              <SettingsRow
                icon={
                  <Icon as={SparklesIcon} className="size-5 text-foreground" />
                }
                label="Capabilities"
                detail={capabilitiesDetail}
                onPress={() => router.push("/settings/capabilities")}
              />
            ) : null}
          </Section>
        ) : null}

        {showUsageSection ? (
          <Section title="Usage">
            {showUsage ? (
              <SettingsRow
                icon={<Icon as={CoinsIcon} className="size-5 text-foreground" />}
                label="Usage"
                detail={usageDetail}
                onPress={() => router.push("/settings/usage")}
                showSeparator={showActivity || search.matches("Billing")}
              />
            ) : null}
            {showActivity ? (
              <SettingsRow
                icon={
                  <Icon as={ShieldCheckIcon} className="size-5 text-foreground" />
                }
                label="Activity"
                detail="Approvals, actions & edits"
                onPress={() => router.push("/settings/activity")}
                showSeparator={search.matches("Billing")}
              />
            ) : null}
            <BillingRow matches={search.matches} />
          </Section>
        ) : null}

        {showSignOut ? (
          <SettingsCard>
            <SettingsRow
              icon={<Icon as={LogOutIcon} className="size-5 text-destructive" />}
              label="Sign out"
              labelDestructive
              onPress={confirmSignOut}
            />
          </SettingsCard>
        ) : null}

        {search.active || searchOpen ? null : (
          <View className="items-center gap-2 px-1 pb-2">
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Privacy policy"
                onPress={() => openWebUrlExternally(PRIVACY_URL)}
              >
                <Text variant="caption" className="opacity-70 underline">
                  Privacy
                </Text>
              </Pressable>
              <Text variant="caption" className="opacity-40">
                ·
              </Text>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Terms of service"
                onPress={() => openWebUrlExternally(TERMS_URL)}
              >
                <Text variant="caption" className="opacity-70 underline">
                  Terms
                </Text>
              </Pressable>
            </View>
            <Text variant="caption" className="opacity-70">
              Pearl {getAppVersionDetail()}
            </Text>
          </View>
        )}
      </SheetScaffold>
      {searchOpen ? (
        <SearchDock
          value={search.query}
          onChangeText={search.setQueryText}
          onDismiss={() => {
            search.setQueryText("");
            chrome?.setSearchOpen(false);
          }}
          placeholder="Search"
          accessibilityLabel="Search settings"
        />
      ) : null}
    </View>
  );
}

function accountTitle(
  name: string | null,
  email: string | null,
): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  const local = email?.split("@")[0]?.trim();
  if (local) return local;
  return "Account";
}

/** Taller Profile row: name, email, and the same destination as Account. */
function AccountRow({
  name,
  email,
  onPress,
  showSeparator = true,
}: {
  readonly name: string | null;
  readonly email: string | null;
  readonly onPress: () => void;
  readonly showSeparator?: boolean;
}) {
  const title = accountTitle(name, email);
  const mark = initials(name, email);
  return (
    <SettingsRow
      iconClassName="size-14 items-center justify-center rounded-[16px] bg-muted"
      icon={
        mark ? (
          <Text variant="title" weight="semibold">
            {mark}
          </Text>
        ) : (
          <Icon as={IdCardIcon} className="size-7 text-foreground" />
        )
      }
      label={title}
      detail={email ?? "Email and password"}
      onPress={onPress}
      showSeparator={showSeparator}
      testID="e2e-open-account"
      accessibilityLabel={email ? `${title}, ${email}` : title}
    />
  );
}

function memoryCountLabel(count: number): string {
  if (count === 0) return "None yet";
  if (count === 1) return "1 saved";
  return `${count} saved`;
}

function formatCents(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return `$${(cents / 100).toFixed(0)}`;
}

function BillingRow({
  matches,
}: {
  readonly matches: (
    ...parts: readonly (string | null | undefined)[]
  ) => boolean;
}) {
  const billingQuery = useQuery({
    queryKey: queryKeys.billingStatus,
    queryFn: fetchBillingStatus,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const status = billingQuery.data ?? null;

  const detail = (() => {
    if (!status || !status.enabled) return "Off";
    if (status.exempt) return "Free pass";
    if (status.trial) {
      if (status.reason === "trial_cap_reached") return "Allowance used — upgrade";
      if (status.remainingCents != null) {
        return `${formatCents(status.remainingCents)} left · trial`;
      }
      return `${formatCents(status.spentCents)} of ${formatCents(status.usageCapCents)} trial`;
    }
    if (status.needsCheckout) return "Subscribe";
    if (status.remainingCents != null) {
      return `${formatCents(status.remainingCents)} left`;
    }
    return `${formatCents(status.spentCents)} of ${formatCents(status.usageCapCents)}`;
  })();

  if (!matches("Billing", detail)) return null;

  return (
    <SettingsRow
      icon={<Icon as={WalletIcon} className="size-5 text-foreground" />}
      label="Billing"
      detail={detail}
      onPress={() => router.push("/settings/billing")}
    />
  );
}
