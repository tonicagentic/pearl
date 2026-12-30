import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  BellIcon,
  Code2Icon,
  CoinsIcon,
  DownloadIcon,
  HardDriveIcon,
  InfoIcon,
  LandmarkIcon,
  Link2Icon,
  LogOutIcon,
  MoonIcon,
  ShieldCheckIcon,
  SparklesIcon,
  WalletIcon,
} from "@/components/ui/icons";

import { SearchDock } from "@/components/search/search-dock";
import { useSettingsModalChromeOptional } from "@/components/settings/settings-modal-chrome";
import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { useAccountDataExport } from "@/components/settings/use-account-data-export";
import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { UserAvatar } from "@/components/ui/user-avatar";
import { getAppVersion } from "@/src/app-version";
import { listArtifacts } from "@/src/artifacts-client";
import { fetchAppleSyncStatus } from "@/src/apple-sync";
import { useAuth } from "@/src/auth";
import { queuedActions } from "@/src/offline/actions";
import { fetchBillingStatus } from "@/src/billing-client";
import { capabilities } from "@/src/offline/settings";
import { getConnectionGrants } from "@/src/connections-client";
import { getCredentialConnections } from "@/src/credentials-client";
import {
  computeDailyUsageSummary,
  type DailyUsageSummary,
} from "@/src/daily-usage";
import {
  CAPABILITIES_ENABLED,
  CODER_SETTINGS_ENABLED,
  FINANCES_ENABLED,
  MODELS_ENABLED,
} from "@/src/feature-flags";
import { fetchFinanceAccounts } from "@/src/finances-client";
import {
  COMPOSER_MODELS,
  getModelSelection,
  subscribeModelSelection,
} from "@/src/model-selection";
import {
  getPushPermissionStatus,
  requestPushNotificationPermission,
} from "@/src/push-notifications";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import {
  getThemePreference,
  setThemePreference,
  subscribeThemePreference,
  THEME_PREFERENCE_OPTIONS,
  themePreferenceLabel,
  type ThemePreference,
} from "@/src/theme-preference";
import { fetchUsageSummary, formatSpendCents } from "@/src/usage-client";
import { useStackSearch } from "@/src/use-stack-search";

export function SettingsScreen() {
  const {
    viewerEmail,
    viewerName,
    viewerImage,
    demoViewing,
    returnFromDemoProfile,
    signOut,
  } = useAuth();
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
  const versionDetail = getAppVersion();
  const selectedLabel =
    COMPOSER_MODELS.find((model) => model.key === selectedKey)?.label ??
    selectedKey;
  const [pushStatus, setPushStatus] = useState<
    "granted" | "denied" | "undetermined" | "loading"
  >("loading");
  const [pushPending, setPushPending] = useState(false);
  const [demoSwitchPending, setDemoSwitchPending] = useState(false);
  const dataExport = useAccountDataExport();

  const capabilitiesQuery = useQuery({
    queryKey: queryKeys.capabilities,
    queryFn: capabilities.read,
    select: (rows) => rows.filter((row) => row.status !== "archived"),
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
  const storageQuery = useQuery({
    queryKey: queryKeys.library,
    queryFn: () => listArtifacts(),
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
  const storageDetail = (() => {
    if (storageQuery.isError) return "Unavailable";
    if (!storageQuery.data) return "Calculating…";
    const count = storageQuery.data.artifacts.length;
    const bytes = storageQuery.data.artifacts.reduce(
      (total, artifact) => total + artifact.size,
      0,
    );
    return `${formatBytes(bytes)} in ${count === 1 ? "1 file" : `${count} files`}`;
  })();

  const financesDetail = (() => {
    const data = financesAccountsQuery.data;
    if (!data) return "Banks, rules & tax";
    const feedCount = data.feeds.length;
    if (feedCount === 0) return "Set up";
    return feedCount === 1 ? "1 bank" : `${String(feedCount)} banks`;
  })();

  const handleToggleNotifications = useCallback(() => {
    if (pushPending) return;
    if (pushStatus === "granted" || pushStatus === "denied") {
      Alert.alert(
        pushStatus === "granted"
          ? "Manage notifications"
          : "Notifications are off",
        "Update Pearl notification permissions in iOS Settings.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Open Settings",
            onPress: () => {
              void Linking.openSettings().catch(() => {});
            },
          },
        ],
      );
      return;
    }
    setPushPending(true);
    void requestPushNotificationPermission()
      .then((next) => setPushStatus(next))
      .finally(() => setPushPending(false));
  }, [pushPending, pushStatus]);

  const confirmSignOut = () => {
    const complete = () => {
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
    Alert.alert(
      "Sign out of Pearl?",
      queuedActions().length
        ? "Unsynced changes on this device will be permanently deleted. Cancel and sync first to keep them."
        : "You can sign in again to access your chats.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: complete },
      ],
    );
  };

  const accountHeading = accountTitle(viewerName, viewerEmail);
  const showAccount = search.matches(
    "Account",
    "Profile",
    "Edit profile",
    "Personal profile",
    "Birthday",
    "Clothing sizes",
    "Preferences",
    "Saved quotes",
    "Bookmarks",
    "Memory",
    accountHeading,
    viewerName,
    viewerEmail,
  );
  const showCharacter = search.matches(
    "Customize Pearl",
    "Character",
    "Color",
    "Accessories",
    "Headwear",
    "Glasses",
    "Personality",
  );
  const showAppearance = search.matches(
    "Appearance",
    "Theme",
    "System",
    "Light",
    "Dark",
    themeDetail,
  );
  const showNotifications = search.matches(
    "Notifications",
    "Enable",
    "push",
    "alerts",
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
    search.matches(
      "Cloud Coding",
      "Coder",
      "Build, PR, deploy",
      "Sandboxes",
      "Repos",
      "GitHub",
    );
  const showModels = MODELS_ENABLED && search.matches("Models", selectedLabel);
  const showCapabilities =
    CAPABILITIES_ENABLED &&
    search.matches(
      "Capabilities",
      capabilitiesDetail,
      "sell",
      "product",
      "service",
    );
  const showUsage = search.matches(
    "Usage",
    "Daily",
    "Limit",
    usageDetail,
    dailyUsage.detailLeft,
  );
  const showSubscription = search.matches(
    "Subscription",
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
  const showAbout = search.matches(
    "About",
    "Privacy",
    "Terms",
    "Legal",
    "Homepage",
    "Support",
    "GitHub",
    "Tonic Agentic",
    versionDetail,
  );
  const showData = search.matches(
    "Data",
    "Storage",
    "Privacy",
    "Share AI traces",
    "PostHog",
    "Pearl Cloud",
    "Encrypted",
    "Offline",
    "Export",
    "Account",
    "Memory",
    "Files",
    "Finances",
    "Business entities",
    "Chats",
    "Projects",
    storageDetail,
  );
  const canOpenDemoProfiles =
    demoViewing !== null ||
    Boolean(viewerEmail?.trim().toLowerCase().endsWith("@tonicagentic.com"));
  const showDemo =
    canOpenDemoProfiles &&
    search.matches(
      "Demo",
      "Profiles",
      demoViewing?.profile.displayName ?? "",
      "Switch account",
    );

  const showUsageSubscriptionSection = showUsage || showSubscription;
  const showPreferencesSection = showCharacter || showAppearance || showNotifications;
  const showPersonalizationAgentSection =
    showModels || showCapabilities;
  const showConnectedMoneySection = showConnections || showCoder || showFinances;
  const showSecurityActivitySection = showActivity || showSignOut;

  return (
    <View style={{ flex: 1 }}>
      <SheetScaffold footer={searchOpen ? <View style={{ height: 72 }} /> : null}>
        {showAccount ? (
          <ProfileHeaderCard
            name={viewerName}
            email={viewerEmail}
            image={viewerImage}
            onPress={() => router.push("/settings/account")}
          />
        ) : null}

        {showDemo ? (
          <Section title="Demo">
            <SettingsRow
              icon={<Icon as={SparklesIcon} className="size-5 text-foreground" />}
              label={
                demoViewing
                  ? `Viewing ${demoViewing.profile.displayName}`
                  : "Demo profiles"
              }
              detail={
                demoViewing
                  ? `${demoViewing.profile.role} · Return to your account`
                  : "Switch into a seeded account"
              }
              onPress={() => {
                if (!demoViewing) {
                  router.push("/settings/demo-profiles");
                  return;
                }
                if (demoSwitchPending) return;
                setDemoSwitchPending(true);
                void returnFromDemoProfile()
                  .then(() => router.replace("/"))
                  .catch((cause) => {
                    Alert.alert(
                      "Couldn't return",
                      cause instanceof Error ? cause.message : "Try again.",
                    );
                  })
                  .finally(() => setDemoSwitchPending(false));
              }}
            />
          </Section>
        ) : null}

        {showUsageSubscriptionSection ? (
          <Section title="Subscription & usage">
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
                showSeparator={showSubscription}
              />
            ) : null}
            {showSubscription ? (
              <SettingsRow
                icon={
                  <Icon as={WalletIcon} className="size-5 text-foreground" />
                }
                label="Subscription"
                detail={dailyUsage.planName}
                onPress={() => router.push("/settings/billing")}
              />
            ) : null}
          </Section>
        ) : null}

        {showPreferencesSection ? (
          <Section title="Preferences">
            {showCharacter ? (
              <SettingsRow
                icon={<Icon as={SparklesIcon} className="size-5 text-foreground" />}
                label="Customize Pearl"
                detail="Color, accessories, and motion"
                onPress={() => router.push("/settings/character")}
                showSeparator={showAppearance || showNotifications}
              />
            ) : null}
            {showAppearance ? (
              <AppearanceInlineRow
                value={themePreference}
                onChange={(next) => {
                  void Haptics.selectionAsync().catch(() => {});
                  void setThemePreference(next);
                }}
                showSeparator={showNotifications}
              />
            ) : null}
            {showNotifications ? (
              <View className="flex-row items-center gap-3 px-4 py-3">
                <View className="size-7 items-center justify-center">
                  <Icon as={BellIcon} className="size-5 text-foreground" />
                </View>
                <View className="min-w-0 flex-1">
                  <Text variant="label" weight="medium">
                    Notifications
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {pushStatus === "granted"
                      ? "Alerts enabled"
                      : pushStatus === "denied"
                        ? "Disabled in iOS Settings"
                        : pushPending
                          ? "Requesting permission…"
                          : "Job updates & approvals"}
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Notifications"
                  value={pushStatus === "granted"}
                  disabled={pushPending}
                  onValueChange={handleToggleNotifications}
                />
              </View>
            ) : null}
          </Section>
        ) : null}

        {showPersonalizationAgentSection ? (
          <Section title="Personalization & agent">
            {showModels ? (
              <SettingsRow
                icon={
                  <Icon as={SparklesIcon} className="size-5 text-foreground" />
                }
                label="Models"
                detail={selectedLabel}
                onPress={() => router.push("/settings/models")}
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

        {showConnectedMoneySection ? (
          <Section title="Connected & money">
            {showConnections ? (
              <SettingsRow
                icon={<Icon as={Link2Icon} className="size-5 text-foreground" />}
                label="Connections"
                detail={connectionsDetail}
                onPress={() => router.push("/settings/plugins")}
                showSeparator={showCoder || showFinances}
              />
            ) : null}
            {showCoder ? (
              <SettingsRow
                icon={<Icon as={Code2Icon} className="size-5 text-foreground" />}
                label="Cloud Coding"
                detail="Sandboxes & repos"
                onPress={() => router.push("/settings/plugins/coder")}
                showSeparator={showFinances}
              />
            ) : null}
            {showFinances ? (
              <SettingsRow
                icon={
                  <Icon as={LandmarkIcon} className="size-5 text-foreground" />
                }
                label="Finances"
                detail={financesDetail}
                onPress={() => router.push("/settings/money")}
              />
            ) : null}
          </Section>
        ) : null}

        {showData ? (
          <>
            <Section
              title="Data"
              footer="Manage AI trace sharing and review what Pearl stores, cloud and device usage, database region, and encryption."
            >
              <SettingsRow
                icon={
                  <Icon
                    as={HardDriveIcon}
                    className="size-5 text-foreground"
                  />
                }
                label="Data & storage"
                detail={storageDetail}
                onPress={() => router.push("/settings/data")}
                showSeparator
              />
              <SettingsRow
                icon={
                  <Icon
                    as={DownloadIcon}
                    className="size-5 text-foreground"
                  />
                }
                label={dataExport.busy ? "Exporting data…" : "Export all data"}
                detail="ZIP archive"
                onPress={dataExport.exportData}
                accessibilityLabel="Export all data"
              />
            </Section>
            {dataExport.error ? (
              <Text
                accessibilityRole="alert"
                variant="secondary"
                tone="destructive"
                className="px-1"
              >
                {dataExport.error}
              </Text>
            ) : null}
          </>
        ) : null}

        {showSecurityActivitySection ? (
          <Section title="Security & activity">
            {showActivity ? (
              <SettingsRow
                icon={
                  <Icon
                    as={ShieldCheckIcon}
                    className="size-5 text-foreground"
                  />
                }
                label="Activity"
                detail="Approvals, actions & edits"
                onPress={() => router.push("/settings/activity")}
                showSeparator={showSignOut}
              />
            ) : null}
            {showSignOut ? (
              <SettingsRow
                icon={
                  <Icon as={LogOutIcon} className="size-5 text-destructive" />
                }
                label="Sign out"
                labelDestructive
                onPress={confirmSignOut}
              />
            ) : null}
          </Section>
        ) : null}

        {showAbout ? (
          <Section>
            <SettingsRow
              icon={<Icon as={InfoIcon} className="size-5 text-foreground" />}
              label="About Pearl"
              detail={versionDetail}
              onPress={() => router.push("/settings/about")}
            />
          </Section>
        ) : null}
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

function accountTitle(name: string | null, email: string | null): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  const local = email?.split("@")[0]?.trim();
  if (local) return local;
  return "Account";
}

/** Centered profile card matching ChatGPT Settings root pattern. */
function ProfileHeaderCard({
  name,
  email,
  image,
  onPress,
}: {
  readonly name: string | null;
  readonly email: string | null;
  readonly image: string | null;
  readonly onPress: () => void;
}) {
  const title = accountTitle(name, email);
  return (
    <SettingsCard>
      <Pressable
        testID="e2e-open-account"
        accessibilityRole="button"
        accessibilityLabel={
          email ? `Edit profile, ${title}, ${email}` : `Edit profile, ${title}`
        }
        onPress={onPress}
        className="items-center gap-2.5 px-5 py-5 active:bg-muted/50"
      >
        <UserAvatar
          image={image}
          name={name}
          email={email}
          size={68}
          shape="squircle"
        />
        <View className="items-center gap-0.5">
          <Text variant="title" weight="semibold" numberOfLines={1}>
            {title}
          </Text>
          {email ? (
            <Text variant="secondary" tone="muted" numberOfLines={1}>
              {email}
            </Text>
          ) : null}
        </View>
        <View className="mt-1 rounded-full bg-muted px-4 py-1.5">
          <Text variant="secondary" weight="medium">
            Edit profile
          </Text>
        </View>
      </Pressable>
    </SettingsCard>
  );
}

function AppearanceInlineRow({
  value,
  onChange,
  showSeparator,
}: {
  readonly value: ThemePreference;
  readonly onChange: (next: ThemePreference) => void;
  readonly showSeparator: boolean;
}) {
  return (
    <View>
      <View className="flex-row items-center gap-3 px-4 py-3">
        <View className="size-7 items-center justify-center">
          <Icon as={MoonIcon} className="size-5 text-foreground" />
        </View>
        <Text variant="label" weight="medium" className="min-w-0 flex-1">
          Appearance
        </Text>
        <View
          accessibilityRole="radiogroup"
          className="flex-row rounded-full bg-muted p-0.5"
        >
          {THEME_PREFERENCE_OPTIONS.map((opt) => {
            const active = opt.value === value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="radio"
                accessibilityState={{ selected: active, checked: active }}
                onPress={() => { if (!active) onChange(opt.value); }}
                hitSlop={{ top: 6, bottom: 6 }}
                className={
                  active
                    ? "min-h-8 min-w-11 items-center justify-center rounded-full bg-card px-2"
                    : "min-h-8 min-w-11 items-center justify-center rounded-full px-2 active:opacity-60"
                }
              >
                <Text
                  variant="caption"
                  weight="medium"
                  tone={active ? "default" : "muted"}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {showSeparator ? (
        <View
          className="ml-14 bg-border"
          style={{ height: StyleSheet.hairlineWidth }}
        />
      ) : null}
    </View>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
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
