import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import {
  BellIcon,
  Building2Icon,
  Code2Icon,
  CoinsIcon,
  HomeIcon,
  IdCardIcon,
  LandmarkIcon,
  ListTreeIcon,
  LogOutIcon,
  MailIcon,
  MoonIcon,
  NotebookPenIcon,
  SparklesIcon,
  WalletIcon,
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
import { useAuth } from "@/src/auth";
import { initials } from "@/src/initials";
import {
  fetchBillingStatus,
  type MobileBillingStatus,
} from "@/src/billing-client";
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
  const [mailboxCount, setMailboxCount] = useState<number | null>(null);
  const [memoryDetail, setMemoryDetail] = useState("Facts Pearl keeps");
  const [capabilitiesDetail, setCapabilitiesDetail] = useState(
    "What you can sell",
  );
  const [usageDetail, setUsageDetail] = useState("Spend by period");
  const [pushStatus, setPushStatus] = useState<
    "granted" | "denied" | "undetermined" | "loading"
  >("loading");
  const [pushPending, setPushPending] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void getPushPermissionStatus().then((status) => {
        if (!cancelled) setPushStatus(status);
      });
      void fetchMemories()
        .then((snapshot) => {
          if (!cancelled) setMemoryDetail(memoryCountLabel(snapshot.entries.length));
        })
        .catch(() => {});
      if (CAPABILITIES_ENABLED) {
        void fetchCapabilities(false)
          .then((rows) => {
            if (!cancelled) {
              setCapabilitiesDetail(
                rows.length === 0
                  ? "What you can sell"
                  : rows.length === 1
                    ? "1 capability"
                    : `${String(rows.length)} capabilities`,
              );
            }
          })
          .catch(() => {});
      }
      if (GMAIL_ENABLED) {
        void listMailboxes()
          .then((next) => {
            if (!cancelled) {
              setMailboxCount(
                next.filter((item) => item.status === "connected").length,
              );
            }
          })
          .catch(() => {
            if (!cancelled) setMailboxCount(null);
          });
      }
      void fetchUsageSummary()
        .then((summary) => {
          if (cancelled || !summary) return;
          const latest = summary.periods[0];
          setUsageDetail(
            latest
              ? `${formatSpendCents(latest.totalCents)} this period`
              : "No usage yet",
          );
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const emailDetail =
    mailboxCount == null
      ? "Gmail accounts"
      : mailboxCount === 0
        ? "None connected"
        : `${mailboxCount} connected`;
  const confirmSignOut = () => {
    const complete = () => {
      // Clear session first, then dismiss the settings fullScreenModal so a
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
  const showLifestyle = search.matches(
    "Lifestyle",
    "Homes",
    "Vehicles",
    "Insurance",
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
  const showUsage = search.matches("Usage", usageDetail);
  const showSignOut = search.matches("Sign out");
  const showNotifications = search.matches(
    "Notifications",
    "Enable",
    "push",
    "alerts",
  );

  const showAccountSection =
    showAccount || showAppearance || showEmail || showNotifications;
  const showMoneySection =
    FINANCES_ENABLED &&
    (showBanking || showBooks || showMoneyTax || showLifestyle);
  const showMake = showCoder;
  const showAgent = showModels || showMemory || showCapabilities;
  const showUsageSection = showUsage || search.matches("Billing");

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
                  showAppearance || showEmail || showNotifications
                }
              />
            ) : null}
            {showAppearance ? (
              <SettingsRow
                icon={<Icon as={MoonIcon} className="size-5 text-indigo-500" />}
                label="Appearance"
                detail={themeDetail}
                onPress={() => router.push("/settings/appearance")}
                showSeparator={showEmail || showNotifications}
              />
            ) : null}
            {showEmail ? (
              <SettingsRow
                icon={<Icon as={MailIcon} className="size-5 text-sky-600" />}
                label="Email"
                detail={emailDetail}
                onPress={() => router.push("/settings/email")}
                showSeparator={showNotifications}
              />
            ) : null}
            {showNotifications ? (
              <SettingsRow
                icon={
                  <Icon as={BellIcon} className="size-5 text-muted-foreground" />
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

        {showMoneySection ? (
          <Section title="Money">
            {showBanking ? (
              <SettingsRow
                icon={
                  <Icon as={LandmarkIcon} className="size-5 text-emerald-600" />
                }
                label="Banking"
                detail="Plaid and linked accounts"
                onPress={() => router.push("/settings/money/bank-feeds")}
                showSeparator={showBooks || showMoneyTax || showLifestyle}
              />
            ) : null}
            {showBooks ? (
              <SettingsRow
                icon={
                  <Icon as={ListTreeIcon} className="size-5 text-sky-600" />
                }
                label="Books"
                detail="Chart of accounts, merchants, rules"
                onPress={() => router.push("/settings/money/books")}
                showSeparator={showMoneyTax || showLifestyle}
              />
            ) : null}
            {showMoneyTax ? (
              <SettingsRow
                icon={
                  <Icon as={Building2Icon} className="size-5 text-rose-600" />
                }
                label="Tax"
                detail="Filing profile and entities"
                onPress={() => router.push("/settings/money/taxes")}
                showSeparator={showLifestyle}
              />
            ) : null}
            {showLifestyle ? (
              <SettingsRow
                icon={<Icon as={HomeIcon} className="size-5 text-teal-600" />}
                label="Lifestyle"
                detail="Homes, vehicles, insurance"
                onPress={() => router.push("/settings/money/lifestyle")}
              />
            ) : null}
          </Section>
        ) : null}

        {showMake ? (
          <Section title="Make">
            {showCoder ? (
              <SettingsRow
                icon={
                  <Icon as={Code2Icon} className="size-5 text-emerald-600" />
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
                  <Icon as={SparklesIcon} className="size-5 text-violet-500" />
                }
                label="Models"
                detail={selectedLabel}
                onPress={() => router.push("/settings/models")}
                showSeparator={showMemory || showCapabilities}
              />
            ) : null}
            {showMemory ? (
              <SettingsRow
                icon={
                  <Icon as={NotebookPenIcon} className="size-5 text-rose-500" />
                }
                label="Memory"
                detail={memoryDetail}
                onPress={() => router.push("/settings/memory")}
                showSeparator={showCapabilities}
              />
            ) : null}
            {showCapabilities ? (
              <SettingsRow
                icon={
                  <Icon as={SparklesIcon} className="size-5 text-emerald-500" />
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
                icon={<Icon as={CoinsIcon} className="size-5 text-amber-500" />}
                label="Usage"
                detail={usageDetail}
                onPress={() => router.push("/settings/usage")}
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
    <View>
      <Pressable
        testID="e2e-open-account"
        accessibilityRole="button"
        accessibilityLabel={email ? `${title}, ${email}` : title}
        className="active:bg-muted/80"
        onPress={onPress}
        style={accountStyles.row}
      >
        <View className="size-14 items-center justify-center rounded-[16px] bg-muted">
          {mark ? (
            <Text variant="title" weight="semibold">
              {mark}
            </Text>
          ) : (
            <Icon as={IdCardIcon} className="size-7 text-blue-500" />
          )}
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="title" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="secondary" numberOfLines={1}>
            {email ?? "Email and password"}
          </Text>
        </View>
        <Text variant="title" tone="muted" weight="light" className="opacity-40">
          ›
        </Text>
      </Pressable>
      {showSeparator ? (
        <View
          className="ml-[84px] bg-border"
          style={accountStyles.separatorHairline}
        />
      ) : null}
    </View>
  );
}

const accountStyles = StyleSheet.create({
  row: {
    minHeight: 84,
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  separatorHairline: {
    height: StyleSheet.hairlineWidth,
  },
});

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
  const [status, setStatus] = useState<MobileBillingStatus | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void fetchBillingStatus().then((next) => {
        if (!cancelled) setStatus(next);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );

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
