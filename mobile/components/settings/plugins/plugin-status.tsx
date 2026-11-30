import type { ReactNode } from "react";
import { View } from "react-native";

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
    <View className="gap-3 rounded-[18px] bg-card px-4 py-4">
      <Text variant="label">{heading}</Text>
      <BulletList items={capabilities.canDo} />
      {capabilities.needsApproval.length > 0 ? (
        <View className="gap-2 pt-1">
          <Text variant="body" weight="medium">
            Needs your approval
          </Text>
          <BulletList items={capabilities.needsApproval} />
        </View>
      ) : null}
    </View>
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
    <View className="gap-2 rounded-[18px] bg-card px-4 py-4">
      <Text variant="label">{title}</Text>
      <Text variant="secondary">
        {body}
      </Text>
    </View>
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
    <View className="gap-0.5">
      <Text variant="caption" weight="medium" className="uppercase tracking-[0.04em]">
        {label}
      </Text>
      <Text variant="body" selectable>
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


