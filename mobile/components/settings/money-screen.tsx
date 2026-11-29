import { View } from "react-native";
import { useRouter } from "expo-router";
import {
  BriefcaseIcon,
  Building2Icon,
  CarIcon,
  CircleDollarSignIcon,
  HomeIcon,
  LandmarkIcon,
  ListTreeIcon,
  ReceiptIcon,
  ShieldIcon,
  StoreIcon,
} from "lucide-react-native";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";

/**
 * Settings → Money index: finances configuration (banks, CoA, tax, lifestyle).
 */
export function MoneyScreen() {
  const router = useRouter();

  return (
    <SheetScaffold
      footer={
        <View className="gap-2 pt-1">
          <Button
            label="Open Finances"
            variant="secondary"
            onPress={() => {
              router.dismiss();
              router.navigate("/finances");
            }}
          />
          <Text variant="caption" className="text-center">
            Spend, transactions, and reconcile.
          </Text>
        </View>
      }
    >
      <View className="gap-1 px-1 pb-2">
        <View className="mb-2 flex-row items-center gap-2">
          <Icon
            as={CircleDollarSignIcon}
            className="size-5 text-emerald-600"
          />
          <Text variant="body" weight="semibold">
            Money
          </Text>
        </View>
        <Text variant="secondary" tone="muted">
          Banks, chart of accounts, tax, and lifestyle.
        </Text>
      </View>

      <Section title="Banking">
        <SettingsCard>
          <SettingsRow
            icon={
              <Icon as={LandmarkIcon} className="size-5 text-emerald-600" />
            }
            label="Bank feeds"
            detail="Plaid and linked accounts"
            onPress={() => router.push("/settings/money/bank-feeds")}
          />
        </SettingsCard>
      </Section>

      <Section title="Books">
        <SettingsCard>
          <SettingsRow
            icon={
              <Icon as={ListTreeIcon} className="size-5 text-sky-600" />
            }
            label="Chart of accounts"
            detail="Groups and categories"
            onPress={() => router.push("/settings/money/chart-of-accounts")}
            showSeparator
          />
          <SettingsRow
            icon={<Icon as={StoreIcon} className="size-5 text-amber-600" />}
            label="Merchants"
            detail="Known payees and keys"
            onPress={() => router.push("/settings/money/merchants")}
            showSeparator
          />
          <SettingsRow
            icon={<Icon as={ReceiptIcon} className="size-5 text-violet-600" />}
            label="Bank rules"
            detail="Auto-categorize and contacts"
            onPress={() => router.push("/settings/money/bank-rules")}
          />
        </SettingsCard>
      </Section>

      <Section title="Tax">
        <SettingsCard>
          <SettingsRow
            icon={
              <Icon as={Building2Icon} className="size-5 text-rose-600" />
            }
            label="Tax profile"
            detail="Filing status and residency"
            onPress={() => router.push("/settings/money/tax")}
            showSeparator
          />
          <SettingsRow
            icon={
              <Icon as={BriefcaseIcon} className="size-5 text-orange-600" />
            }
            label="Entities"
            detail="Pass-through LLCs and businesses"
            onPress={() => router.push("/settings/money/entities")}
          />
        </SettingsCard>
      </Section>

      <Section title="Lifestyle">
        <SettingsCard>
          <SettingsRow
            icon={<Icon as={HomeIcon} className="size-5 text-teal-600" />}
            label="Homes"
            detail="Addresses and home costs"
            onPress={() => router.push("/settings/money/homes")}
            showSeparator
          />
          <SettingsRow
            icon={<Icon as={CarIcon} className="size-5 text-indigo-600" />}
            label="Vehicles"
            detail="Cars and ownership"
            onPress={() => router.push("/settings/money/vehicles")}
            showSeparator
          />
          <SettingsRow
            icon={<Icon as={ShieldIcon} className="size-5 text-cyan-600" />}
            label="Insurance"
            detail="Health, auto, and home"
            onPress={() => router.push("/settings/money/insurance")}
          />
        </SettingsCard>
      </Section>
    </SheetScaffold>
  );
}
