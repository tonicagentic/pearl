import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";

import { SettingsButton } from "@/components/settings/native";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { capabilitiesForConnection } from "../../../../lib/plugins/capabilities";
import {
  listMailboxes,
  type MailboxClientSummary,
} from "@/src/mailboxes-client";
import { CapabilitiesCard, StatusCard } from "./plugin-status";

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
    <View className="gap-4">
      <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
        <Text variant="label">
          Gmail accounts
        </Text>
        <Text variant="secondary">
          {loading && mailboxes == null
            ? "Loading…"
            : connectedCount === 0
              ? "None connected"
              : `${connectedCount} connected`}
        </Text>
        {mailboxes?.map((mailbox) => (
          <Text key={mailbox.id} variant="body" numberOfLines={1}>
            {mailbox.nickname?.trim()
              ? `${mailbox.nickname.trim()} · ${mailbox.emailLabel ?? "Gmail"}`
              : (mailbox.emailLabel ?? "Gmail account")}
            {mailbox.status === "connected" && !mailbox.canModify
              ? " · needs reconnect"
              : ""}
          </Text>
        ))}
        {error ? (
          <Text variant="secondary" tone="destructive" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <SettingsButton
          hosted
          label="Manage Email"
          onPress={() => router.push("/settings/email")}
        />
      </View>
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

