import { View } from "react-native";
import { CheckIcon, ShieldCheckIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import type { PluginCapabilities } from "../../../../lib/plugins/capabilities";

export function CapabilitiesCard({
  capabilities,
  heading,
}: {
  readonly capabilities: PluginCapabilities;
  readonly heading: string;
}) {
  return (
    <Section title={heading}>
      <View className="gap-2.5 px-4 py-3.5">
        {capabilities.canDo.map((item) => (
          <View key={item} className="flex-row items-start gap-2.5">
            <View className="mt-0.5 size-4 items-center justify-center rounded-full bg-muted">
              <Icon as={CheckIcon} className="size-3 text-foreground" />
            </View>
            <Text variant="secondary" className="min-w-0 flex-1 leading-5">
              {item}
            </Text>
          </View>
        ))}

        {capabilities.needsApproval.length > 0 ? (
          <View className="mt-1 gap-2 border-t border-border/60 pt-3">
            <View className="flex-row items-center gap-1.5">
              <Icon
                as={ShieldCheckIcon}
                className="size-3.5 text-muted-foreground"
              />
              <Text variant="caption" weight="semibold" tone="muted">
                Always asks for your approval
              </Text>
            </View>
            {capabilities.needsApproval.map((item) => (
              <View key={item} className="flex-row items-start gap-2.5">
                <View className="mt-1.5 size-1.5 rounded-full bg-muted-foreground/60" />
                <Text
                  variant="secondary"
                  tone="muted"
                  className="min-w-0 flex-1 leading-5"
                >
                  {item}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Section>
  );
}

export function StatusCard({
  title,
  body,
}: {
  readonly title: string;
  readonly body: string;
}) {
  return (
    <SettingsCard>
      <View className="gap-1 px-4 py-3.5">
        <Text variant="label" weight="medium">
          {title}
        </Text>
        <Text variant="secondary" tone="muted">
          {body}
        </Text>
      </View>
    </SettingsCard>
  );
}

export function DetailRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3 px-4 py-3">
      <Text variant="secondary" tone="muted">
        {label}
      </Text>
      <Text
        variant="body"
        weight="medium"
        selectable
        numberOfLines={1}
        className="min-w-0 shrink text-right"
      >
        {value}
      </Text>
    </View>
  );
}

export function BulletList({ items }: { readonly items: readonly string[] }) {
  return (
    <View className="gap-2">
      {items.map((item) => (
        <View key={item} className="flex-row gap-2">
          <Text variant="secondary">•</Text>
          <Text variant="secondary" className="min-w-0 flex-1">
            {item}
          </Text>
        </View>
      ))}
    </View>
  );
}
