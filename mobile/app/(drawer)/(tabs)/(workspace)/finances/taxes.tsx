import type { ComponentProps } from "react";
import { RefreshControl, ScrollView } from "react-native";
import { useCSSVariable } from "uniwind";

import { FINANCE_GUTTER } from "@/components/finances/finance-ui";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { MoneyTaxesScreen } from "@/components/settings/money/taxes-screen";
import type { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { RequireSignedIn } from "@/src/require-signed-in";

function FinanceScaffold({ children, onRefresh, refreshing }: ComponentProps<typeof SheetScaffold>) {
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;
  return (
    <ScreenChrome title="Taxes" leading="back">
      <ScrollView style={{ flex: 1, backgroundColor }} keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: FINANCE_GUTTER, paddingTop: 8, gap: 20,
          paddingBottom: hubListContentBottom({ withFab: false }) }}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
        {children}
      </ScrollView>
    </ScreenChrome>
  );
}

export default function TaxesRoute() {
  return (
    <RequireSignedIn>
      <MoneyTaxesScreen scaffold={FinanceScaffold} />
    </RequireSignedIn>
  );
}
