import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { MailIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { capabilitiesForConnection } from "../../../../lib/plugins/capabilities";
import {
  listMailboxes,
  type MailboxClientSummary,
} from "@/src/mailboxes-client";
import { CapabilitiesCard } from "./plugin-status";

export function GmailMailboxSummaryPanel() {
  const [mailboxes, setMailboxes] = useState<
    readonly MailboxClientSummary[] | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const capabilities = capabilitiesForConnection("gmail");
  const connectedCount =
    mailboxes?.filter((item) => item.status === "connected").length ?? 0;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      void listMailboxes()
        .then((next) => {
          if (!cancelled) {
            setMailboxes(next);
            setError(null);
          }
        })
        .catch((cause) => {
          if (!cancelled) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load mailboxes.",
            );
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  return (
    <View className="gap-5">
      <Section title="Gmail accounts">
        {mailboxes && mailboxes.length > 0 ? (
          mailboxes.map((mailbox) => (
            <View key={mailbox.id}>
              <View className="flex-row items-center justify-between gap-3 px-4 py-3">
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="body" weight="medium" numberOfLines={1}>
                    {mailbox.nickname?.trim() ||
                      mailbox.emailLabel ||
                      "Gmail account"}
                  </Text>
                  {mailbox.nickname?.trim() && mailbox.emailLabel ? (
                    <Text variant="secondary" tone="muted" numberOfLines={1}>
                      {mailbox.emailLabel}
                    </Text>
                  ) : null}
                  {mailbox.status === "connected" && !mailbox.canModify ? (
                    <Text variant="caption" className="text-amber-600">
                      Reconnect to enable archive and mark-read
                    </Text>
                  ) : null}
                </View>
                <View
                  className={`size-2 rounded-full ${
                    mailbox.status === "connected"
                      ? mailbox.canModify
                        ? "bg-emerald-500"
                        : "bg-amber-500"
                      : "bg-muted-foreground/40"
                  }`}
                />
              </View>
              <View
                className="ml-4 bg-border"
                style={{ height: StyleSheet.hairlineWidth }}
              />
            </View>
          ))
        ) : (
          <View className="px-4 py-3.5">
            <Text variant="secondary" tone="muted">
              {loading && mailboxes == null
                ? "Loading…"
                : "No Gmail accounts connected yet."}
            </Text>
            <View
              className="mt-3 bg-border"
              style={{ height: StyleSheet.hairlineWidth }}
            />
          </View>
        )}

        {error ? (
          <Text
            variant="secondary"
            tone="destructive"
            accessibilityRole="alert"
            className="px-4 pb-2"
          >
            {error}
          </Text>
        ) : null}

        <SettingsRow
          icon={<Icon as={MailIcon} className="size-5 text-muted-foreground" />}
          label={
            connectedCount > 0 ? "Manage Gmail accounts" : "Connect Gmail"
          }
          detail={
            connectedCount > 0
              ? `${connectedCount} ${connectedCount === 1 ? "account" : "accounts"} linked`
              : "Add one or more Gmail addresses"
          }
          onPress={() => router.push("/settings/email")}
        />
      </Section>

      {capabilities ? (
        <CapabilitiesCard
          capabilities={capabilities}
          heading={
            connectedCount > 0
              ? "What Pearl can do"
              : "What Pearl can do after you connect"
          }
        />
      ) : null}
    </View>
  );
}
