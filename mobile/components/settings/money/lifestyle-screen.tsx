import { useRouter } from "expo-router";
import { CarIcon, HomeIcon, ShieldIcon } from "lucide-react-native";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Icon } from "@/components/ui/icon";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";

/** Settings → Money → Lifestyle. */
export function MoneyLifestyleScreen() {
  const router = useRouter();

  return (
    <SheetScaffold>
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
    </SheetScaffold>
  );
}
