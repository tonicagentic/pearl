import { useRouter } from "expo-router";
import { ListTreeIcon, ReceiptIcon, StoreIcon } from "@/components/ui/icons";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Icon } from "@/components/ui/icon";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";

/** Settings → Money → Books. */
export function MoneyBooksScreen() {
  const router = useRouter();

  return (
    <SheetScaffold>
      <SettingsCard>
        <SettingsRow
          icon={<Icon as={ListTreeIcon} className="size-5 text-foreground" />}
          label="Chart of accounts"
          detail="Groups and categories"
          onPress={() => router.push("/settings/money/chart-of-accounts")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={StoreIcon} className="size-5 text-foreground" />}
          label="Merchants"
          detail="Known payees and keys"
          onPress={() => router.push("/settings/money/merchants")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={ReceiptIcon} className="size-5 text-foreground" />}
          label="Bank rules"
          detail="Auto-categorize and contacts"
          onPress={() => router.push("/settings/money/bank-rules")}
        />
      </SettingsCard>
    </SheetScaffold>
  );
}
