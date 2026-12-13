import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  BellIcon,
  Code2Icon,
  CoinsIcon,
  LandmarkIcon,
  Link2Icon,
  LogOutIcon,
  MoonIcon,
  NotebookPenIcon,
  ShieldCheckIcon,
  SparklesIcon,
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
import { UserAvatar } from "@/components/ui/user-avatar";
import { getAppVersionDetail } from "@/src/app-version";
import { fetchAppleSyncStatus } from "@/src/apple-sync";
import { useAuth } from "@/src/auth";
import { fetchBillingStatus } from "@/src/billing-client";
import { getConnectionGrants } from "@/src/connections-client";
import { getCredentialConnections } from "@/src/credentials-client";
import {
  CAPABILITIES_ENABLED,
  CODER_SETTINGS_ENABLED,
  FINANCES_ENABLED,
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
import { fetchCapabilities } from "@/src/capabilities-client";
import { fetchFinanceAccounts } from "@/src/finances-client";
import { fetchMemories } from "@/src/memory-client";
import { fetchSkills } from "@/src/skills-client";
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
import {
  computeDailyUsageSummary,
  type DailyUsageSummary,
} from "@/src/daily-usage";
import { useStackSearch } from "@/src/use-stack-search";

export function SettingsScreen() {
  const { viewerEmail, viewerName, viewerImage, signOut } = useAuth();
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
  const skillsQuery = useQuery({
    queryKey: queryKeys.skills,
    queryFn: fetchSkills,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const capabilitiesQuery = useQuery({
    queryKey: queryKeys.capabilities,
    queryFn: () => fetchCapabilities(false),
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: CAPABILITIES_ENABLED,
  });
  const isIos = Platform.OS === "ios";
  const appleSyncQuery = useQuery({
    queryKey: queryKeys.appleSyncStatus,
    queryFn: fetchAppleSyncStatus,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: isIos,
  });
  const connectionGrantsQuery = useQuery({
    queryKey: queryKeys.connectionGrants,
    queryFn: getConnectionGrants,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const credentialConnectionsQuery = useQuery({
    queryKey: queryKeys.credentialConnections,
    queryFn: getCredentialConnections,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const usageQuery = useQuery({
    queryKey: queryKeys.usageSummary,
    queryFn: () => fetchUsageSummary(),
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const billingQuery = useQuery({
    queryKey: queryKeys.billingStatus,
    queryFn: fetchBillingStatus,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const financesAccountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: FINANCES_ENABLED,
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
  const skillsDetail = skillsQuery.data
    ? skillCountLabel(skillsQuery.data.skills.length)
    : "Instructions";
  const capabilitiesDetail = capabilitiesQuery.data
    ? capabilitiesQuery.data.length === 0
      ? "What you can sell"
      : capabilitiesQuery.data.length === 1
        ? "1 capability"
        : `${String(capabilitiesQuery.data.length)} capabilities`
    : "What you can sell";
  const usageDetail = (() => {
    const summary = usageQuery.data;
    if (!summary) return "Spend by period";
    const latest = summary.periods[0];
    return latest
      ? `${formatSpendCents(latest.totalCents)} this period`
      : "No usage yet";
  })();
  const dailyUsage = computeDailyUsageSummary(
    billingQuery.data ?? null,
    usageQuery.data ?? null,
  );

  const connectionsDetail = (() => {
    const grantsLoaded = connectionGrantsQuery.data !== undefined;
    const credsLoaded = credentialConnectionsQuery.data !== undefined;
    const appleLoaded = !isIos || appleSyncQuery.data !== undefined;
    if (!grantsLoaded && !credsLoaded && !appleLoaded) return "Manage accounts";

    const oauthCount = (connectionGrantsQuery.data ?? []).filter(
      (grant) => grant.status === "connected",
    ).length;
    const credCount = (credentialConnectionsQuery.data ?? []).filter(
      (cred) => cred.status === "connected",
    ).length;
    const sources = appleSyncQuery.data?.sources;
    const appleCount = sources
      ? Number(Boolean(sources.calendar.enabled)) +
        Number(Boolean(sources.reminders.enabled)) +
        Number(Boolean(sources.contacts.enabled))
      : 0;
    const total = oauthCount + credCount + appleCount;
    return total > 0 ? `${String(total)} connected` : "Add accounts";
  })();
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
    "Profile",
    accountHeading,
    viewerName,
    viewerEmail,
  );
  const showAppearance = search.matches(
    "Appearance",
    "Theme",
    "System",
    "Light",
    "Dark",
    themeDetail,
  );
  const showConnections = search.matches(
    "Connections",
    "Plugins",
    "Integrations",
    "OAuth",
    "Email",
    "Gmail",
    "Calendar",
    "GitHub",
    "Google",
    "Apple Calendar",
    "Apple Reminders",
    "Apple Contacts",
    "iCloud",
    connectionsDetail,
  );
  const financesDetail = (() => {
    const data = financesAccountsQuery.data;
    if (!data) return "Banks, rules & tax";
    const feedCount = data.feeds.length;
    if (feedCount === 0) return "Set up";
    return feedCount === 1 ? "1 bank" : `${String(feedCount)} banks`;
  })();
  const showFinances =
    FINANCES_ENABLED &&
    search.matches(
      "Finances",
      "Money",
      "Banking",
      "Bank feeds",
      "Plaid",
      "Books",
      "Categories",
      "Chart of accounts",
      "Merchants",
      "Bank rules",
      "Tax",
      "Tax profile",
      "Entities",
      financesDetail,
    );
  const showCoder =
    CODER_SETTINGS_ENABLED &&
    search.matches("Coder", "Build, PR, deploy", "Sandboxes", "Repos", "GitHub");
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
  const showSkills = search.matches(
    "Skills",
    "Instructions",
    "Workflows",
    skillsDetail,
  );
  const showUsage = search.matches(
    "Usage",
    "Daily",
    "Limit",
    usageDetail,
    dailyUsage.detailLeft,
  );
  const showPlan = search.matches(
    "Plan",
    "Billing",
    "Daily",
    "Limit",
    dailyUsage.planName,
    dailyUsage.planDetail,
  );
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

  const showUsagePlanSection = showUsage || showPlan;
  const showAccountSection =
    showAppearance ||
    showMemory ||
    showConnections ||
    showNotifications;
  const showFinancesSection = showFinances;
  const showAgent =
    showModels ||
    showCoder ||
    showSkills ||
    showCapabilities;
  const showActivitySection = showActivity;

  return (
    <View style={{ flex: 1 }}>
      <SheetScaffold footer={searchOpen ? <View style={{ height: 72 }} /> : null}>
        {showAccount ? (
          <SettingsCard>
            <AccountRow
              name={viewerName}
              email={viewerEmail}
              image={viewerImage}
              onPress={() => router.push("/settings/account")}
              showSeparator={false}
            />
          </SettingsCard>
        ) : null}

        {showUsagePlanSection ? (
          <Section title="Usage & plan">
            <DailyLimitSummaryBlock
              summary={dailyUsage}
              onPress={() => router.push("/settings/usage")}
            />
            {showUsage ? (
              <SettingsRow
                icon={<Icon as={CoinsIcon} className="size-5 text-foreground" />}
                label="Usage"
                detail={usageDetail}
                onPress={() => router.push("/settings/usage")}
                showSeparator={showPlan}
              />
            ) : null}
            {showPlan ? (
              <SettingsRow
                icon={<Icon as={WalletIcon} className="size-5 text-foreground" />}
                label="Plan"
                detail={dailyUsage.planDetail}
                onPress={() => router.push("/settings/billing")}
              />
            ) : null}
          </Section>
        ) : null}

        {showAccountSection ? (
          <Section title="Account">
            {showAppearance ? (
              <SettingsRow
                icon={<Icon as={MoonIcon} className="size-5 text-foreground" />}
                label="Appearance"
                detail={themeDetail}
                onPress={() => router.push("/settings/appearance")}
                showSeparator={
                  showMemory || showConnections || showNotifications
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
                showSeparator={showConnections || showNotifications}
              />
            ) : null}
            {showConnections ? (
              <SettingsRow
                icon={<Icon as={Link2Icon} className="size-5 text-foreground" />}
                label="Connections"
                detail={connectionsDetail}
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

        {showFinancesSection ? (
          <Section title="Finances">
            <SettingsRow
              icon={
                <Icon as={LandmarkIcon} className="size-5 text-foreground" />
              }
              label="Finances"
              detail={financesDetail}
              onPress={() => router.push("/settings/money")}
            />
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
                  showCoder ||
                  showSkills ||
                  showCapabilities
                }
              />
            ) : null}
            {showCoder ? (
              <SettingsRow
                icon={
                  <Icon as={Code2Icon} className="size-5 text-foreground" />
                }
                label="Coder"
                detail="Sandboxes & repos"
                onPress={() => router.push("/settings/plugins/coder")}
                showSeparator={showSkills || showCapabilities}
              />
            ) : null}
            {showSkills ? (
              <SettingsRow
                icon={<Icon as={WrenchIcon} className="size-5 text-foreground" />}
                label="Skills"
                detail={skillsDetail}
                onPress={() => router.push("/settings/skills")}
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

        {showActivitySection ? (
          <Section title="Activity">
            <SettingsRow
              icon={
                <Icon as={ShieldCheckIcon} className="size-5 text-foreground" />
              }
              label="Activity"
              detail="Approvals, actions & edits"
              onPress={() => router.push("/settings/activity")}
            />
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

/** Taller Profile row: avatar, name, email, and the same destination as Account. */
function AccountRow({
  name,
  email,
  image,
  onPress,
  showSeparator = true,
}: {
  readonly name: string | null;
  readonly email: string | null;
  readonly image: string | null;
  readonly onPress: () => void;
  readonly showSeparator?: boolean;
}) {
  const title = accountTitle(name, email);
  return (
    <SettingsRow
      iconClassName="size-14 items-center justify-center"
      icon={
        <UserAvatar
          image={image}
          name={name}
          email={email}
          size={56}
          shape="squircle"
        />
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

function skillCountLabel(count: number): string {
  if (count === 0) return "None yet";
  if (count === 1) return "1 skill";
  return `${count} skills`;
}

function DailyLimitSummaryBlock({
  summary,
  onPress,
}: {
  readonly summary: DailyUsageSummary;
  readonly onPress: () => void;
}) {
  const fillClass =
    summary.tone === "limit"
      ? "bg-destructive"
      : summary.tone === "warning"
        ? "bg-amber-500"
        : "bg-foreground";
  const rightTone =
    summary.tone === "limit"
      ? "destructive"
      : summary.hasDailyLimit
        ? "default"
        : "muted";

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${summary.planName}, ${summary.headlineRight}, ${summary.detailLeft}`}
        className="gap-2.5 px-4 pt-4 pb-3.5 active:bg-muted/80"
        onPress={onPress}
      >
        <View className="flex-row items-baseline justify-between gap-3">
          <Text
            variant="label"
            weight="semibold"
            className="min-w-0 flex-1"
            numberOfLines={1}
          >
            {summary.planName}
          </Text>
          <Text
            variant="secondary"
            weight="semibold"
            tone={rightTone}
            className="tabular-nums"
          >
            {summary.headlineRight}
          </Text>
        </View>

        {summary.hasDailyLimit ? (
          <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <View
              className={`h-full rounded-full ${fillClass}`}
              style={{ width: `${summary.barPercent}%` }}
            />
          </View>
        ) : null}

        <View className="flex-row items-center justify-between gap-2">
          <Text
            variant="caption"
            tone="muted"
            className="min-w-0 flex-1 tabular-nums"
            numberOfLines={1}
          >
            {summary.detailLeft}
          </Text>
          {summary.detailRight ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {summary.detailRight}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <View
        className="ml-3.5 bg-border"
        style={{ height: StyleSheet.hairlineWidth }}
      />
    </View>
  );
}
