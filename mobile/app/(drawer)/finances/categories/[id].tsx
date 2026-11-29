import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { FinancesCategoryScreen } from "@/components/finances/finances-category-screen";
import { Text } from "@/components/ui/text";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function FinancesCategoryRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const raw = params.id;
  const id = typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : undefined;

  if (!id) {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <Text variant="body" tone="muted">
          Missing category.
        </Text>
      </View>
    );
  }

  return (
    <RequireSignedIn>
      <FinancesCategoryScreen categoryRouteId={id} />
    </RequireSignedIn>
  );
}
