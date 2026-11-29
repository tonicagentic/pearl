import { useRouter } from "expo-router";
import { ListTreeIcon, ReceiptIcon, StoreIcon } from "lucide-react-native";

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
          icon={<Icon as={ListTreeIcon} className="size-5 text-sky-600" />}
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
    </SheetScaffold>
  );
}
