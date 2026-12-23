import { ScrollView } from "react-native";
import { useCSSVariable } from "uniwind";

import { useFinancePush } from "@/components/finances/finance-navigation";
import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function ConnectedBanksRoute() {
  const openFinance = useFinancePush();
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;

  return (
    <RequireSignedIn>
      <ScreenChrome title="Connected banks" leading="back">
        <ScrollView
          style={{ flex: 1, backgroundColor }}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 8,
            paddingBottom: hubListContentBottom({ withFab: false }),
          }}
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
        >
          <FinancesConnectionsPanel
            onReconcileAccount={(accountId) =>
              openFinance("/finances/reconcile", accountId)
            }
          />
        </ScrollView>
      </ScreenChrome>
    </RequireSignedIn>
  );
}
