import { useRouter } from "expo-router";
import { BriefcaseIcon, Building2Icon } from "@/components/ui/icons";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Icon } from "@/components/ui/icon";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";

/** Settings → Money → Tax. */
export function MoneyTaxesScreen() {
  const router = useRouter();

  return (
    <SheetScaffold>
      <SettingsCard>
        <SettingsRow
          icon={<Icon as={Building2Icon} className="size-5 text-foreground" />}
          label="Tax profile"
          detail="Filing status and residency"
          onPress={() => router.push("/settings/money/tax")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={BriefcaseIcon} className="size-5 text-foreground" />}
          label="Entities"
          detail="Pass-through LLCs and businesses"
          onPress={() => router.push("/settings/money/entities")}
        />
      </SettingsCard>
    </SheetScaffold>
  );
}
