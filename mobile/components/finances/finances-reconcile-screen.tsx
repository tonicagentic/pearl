import { ScrollView } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useCSSVariable } from "uniwind";

import { FinancesReconcilePanel } from "@/components/finances/finances-reconcile-panel";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";

function paramOne(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Dedicated Reconcile screen reached from Needs attention, Accounts, or ... menu. */
export function FinancesReconcileScreen() {
  const params = useLocalSearchParams<{ accountId?: string | string[]; tab?: string | string[] }>();
  const initialTab = paramOne(params.tab) === "statements" ? "statements" : "review";
  const initialAccountId = paramOne(params.accountId) ?? "";
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  return (
    <ScreenChrome title="Review & statements" leading="back">
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 12,
        }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <OfflineBanner compact className="px-0" />
        <FinancesReconcilePanel initialAccountId={initialAccountId} initialTab={initialTab} />
      </ScrollView>
    </ScreenChrome>
  );
}
