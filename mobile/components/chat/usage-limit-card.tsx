import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import type { UsageLimitPrompt } from "@/lib/billing/usage-limit-prompt";

export function UsageLimitCard({
  prompt,
  pending,
  error,
  onUpgrade,
  onRaiseCap,
  onBuyPack,
  onEnableExtended,
}: {
  readonly prompt: UsageLimitPrompt;
  readonly pending: string | null;
  readonly error: string | null;
  readonly onUpgrade: () => void;
  readonly onRaiseCap: (nextCapCents: number) => void;
  readonly onBuyPack: (productId: string) => void;
  readonly onEnableExtended: () => void;
}) {
  const busy = pending != null;

  return (
    <View
      accessibilityLiveRegion="polite"
      className="bg-card border-border/60 mx-4 mb-2 gap-2 rounded-2xl border px-3.5 py-3"
    >
      <Text variant="label" weight="medium">
        {prompt.title}
      </Text>
      <Text variant="secondary" tone="muted">
        {prompt.detail}
      </Text>
      <View className="mt-1 flex-row flex-wrap gap-2">
        {prompt.kind === "upgrade" ? (
          <LimitButton
            label={pending === "upgrade" ? "Opening…" : prompt.actionLabel}
            disabled={busy}
            onPress={onUpgrade}
          />
        ) : null}
        {prompt.kind === "raise-cap"
          ? prompt.increments.map((increment) => (
              <LimitButton
                key={increment.nextCapCents}
                label={
                  pending === `cap:${increment.nextCapCents}`
                    ? "Saving…"
                    : increment.label
                }
                disabled={busy}
                onPress={() => onRaiseCap(increment.nextCapCents)}
              />
            ))
          : null}
        {(prompt.kind === "apple-packs" ||
          prompt.kind === "stripe-packs" ||
          prompt.kind === "raise-cap")
          ? prompt.packs.map((pack) => (
              <LimitButton
                key={pack.lookupKey}
                label={
                  pending === `pack:${pack.lookupKey}`
                    ? prompt.kind === "stripe-packs" ||
                      (prompt.kind === "raise-cap" && prompt.packRail === "stripe")
                      ? "Opening…"
                      : "Purchasing…"
                    : pack.label
                }
                disabled={busy}
                onPress={() => onBuyPack(pack.lookupKey)}
              />
            ))
          : null}
        {prompt.kind === "extended-usage" ||
        (prompt.kind === "stripe-packs" && prompt.offerExtendedUsage) ? (
          <LimitButton
            label={
              pending === "extended"
                ? "Opening…"
                : prompt.kind === "extended-usage"
                  ? prompt.actionLabel
                  : (prompt.actionLabel ?? "Enable automatic usage billing")
            }
            disabled={busy}
            onPress={onEnableExtended}
          />
        ) : null}
        {prompt.kind === "raise-cap" ? (
          <LimitButton
            label="Settings"
            disabled={busy}
            tone="quiet"
            onPress={() => router.push(prompt.settingsHref)}
          />
        ) : null}
      </View>
      {error ? (
        <Text variant="caption" tone="destructive" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function LimitButton({
  label,
  disabled,
  onPress,
  tone = "primary",
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly tone?: "primary" | "quiet";
}) {
  const primary = tone === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      className={
        primary
          ? "bg-primary min-h-11 justify-center rounded-full px-4 active:opacity-80 disabled:opacity-50"
          : "min-h-11 justify-center rounded-full px-3 active:opacity-60 disabled:opacity-50"
      }
      onPress={onPress}
    >
      <Text
        variant="label"
        weight="medium"
        className={primary ? "text-primary-foreground" : undefined}
        tone={primary ? undefined : "muted"}
      >
        {label}
      </Text>
    </Pressable>
  );
}
