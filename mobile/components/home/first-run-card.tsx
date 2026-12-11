import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { XIcon } from "lucide-react-native";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { setHomeOverviewPage } from "@/components/home/home-overview-context";
import { useActiveChat } from "@/src/chat-context";
import { saveProfile } from "@/src/profile-client";

const STORAGE_KEY = "pearl.firstRunOnboarding.dismissed";

const FIRST_REQUESTS = [
  "Triage my inbox",
  "Build a daily habit panel on my Feed",
  "Plan a goal",
] as const;

const CONNECTION_LINKS = [
  { label: "Plugins", href: "/settings/plugins" as const },
  { label: "Banking", href: "/settings/money/bank-feeds" as const },
] as const;

type Step = 1 | 2 | 3;

/**
 * Mobile first-run card — same 3-step loop as web, dismissible forever.
 */
export function FirstRunCard({
  enabled,
}: {
  readonly enabled: boolean;
}) {
  const router = useRouter();
  const { startNewChatWithMessage } = useActiveChat();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void SecureStore.getItemAsync(STORAGE_KEY).then((value) => {
      if (!cancelled && value !== "1") setOpen(true);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const dismiss = useCallback(() => {
    void SecureStore.setItemAsync(STORAGE_KEY, "1");
    setOpen(false);
  }, []);

  const runPrompt = useCallback(
    (prompt: string) => {
      dismiss();
      startNewChatWithMessage(prompt);
      setHomeOverviewPage("chat", "tap");
    },
    [dismiss, startNewChatWithMessage],
  );

  const continueFromProfile = useCallback(async () => {
    setSaveError(null);
    const displayName = name.trim();
    const primaryResidence = city.trim();
    if (!displayName && !primaryResidence) {
      setStep(2);
      return;
    }
    setSaving(true);
    try {
      await saveProfile({
        displayName: displayName || undefined,
        primaryResidence: primaryResidence || undefined,
      });
      setStep(2);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "Could not save profile.",
      );
    } finally {
      setSaving(false);
    }
  }, [city, name]);

  if (!open) return null;

  return (
    <View className="mx-4 mb-3 rounded-2xl border border-border bg-card p-4">
      <View className="mb-2 flex-row items-start justify-between">
        <View className="min-w-0 flex-1 pr-3">
          <Text className="text-muted-foreground text-xs uppercase tracking-wide">
            Step {step} of 3
          </Text>
          <Text className="text-foreground mt-1 text-base font-medium">
            {step === 1
              ? "A little about you"
              : step === 2
                ? "Connect everyday services"
                : "Your first request"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={dismiss}
          className="size-9 items-center justify-center"
        >
          <Icon as={XIcon} className="text-muted-foreground size-4" />
        </Pressable>
      </View>

      {step === 1 ? (
        <View className="gap-2">
          <Text className="text-muted-foreground text-sm">
            Optional — Pearl saves this to Profile.
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Name"
            editable={!saving}
            className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
            placeholderTextColor="#9ca3af"
          />
          <TextInput
            value={city}
            onChangeText={setCity}
            placeholder="City"
            editable={!saving}
            className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
            placeholderTextColor="#9ca3af"
          />
          {saveError ? (
            <Text className="text-destructive text-sm">{saveError}</Text>
          ) : null}
          <View className="mt-1 flex-row items-center justify-end gap-3">
            <Pressable onPress={dismiss} disabled={saving}>
              <Text className="text-muted-foreground text-sm">Skip</Text>
            </Pressable>
            <Pressable
              onPress={() => void continueFromProfile()}
              disabled={saving}
              className="flex-row items-center gap-2"
            >
              {saving ? <ActivityIndicator size="small" /> : null}
              <Text className="text-foreground text-sm font-medium">
                {saving ? "Saving…" : "Continue"}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {step === 2 ? (
        <View className="gap-2">
          <Text className="text-muted-foreground text-sm">
            Connect Gmail, Calendar, Plaid, Slack, or Outlook when you are ready.
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {CONNECTION_LINKS.map((link) => (
              <Pressable
                key={link.href}
                onPress={() => router.push(link.href)}
                className="rounded-xl bg-muted/60 px-3 py-2 active:opacity-80"
              >
                <Text className="text-foreground text-sm">{link.label}</Text>
              </Pressable>
            ))}
          </View>
          <View className="mt-1 flex-row justify-end gap-3">
            <Pressable onPress={() => setStep(3)}>
              <Text className="text-muted-foreground text-sm">Skip</Text>
            </Pressable>
            <Pressable onPress={() => setStep(3)}>
              <Text className="text-foreground text-sm font-medium">
                Continue
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {step === 3 ? (
        <View className="gap-2">
          {FIRST_REQUESTS.map((prompt) => (
            <Pressable
              key={prompt}
              onPress={() => runPrompt(prompt)}
              className="rounded-xl bg-muted/60 px-3 py-2.5 active:opacity-80"
            >
              <Text className="text-foreground text-sm">{prompt}</Text>
            </Pressable>
          ))}
          <Pressable onPress={dismiss} className="mt-1 self-end">
            <Text className="text-muted-foreground text-sm">I&apos;ll explore</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
