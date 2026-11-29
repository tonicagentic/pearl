import { useLocalSearchParams } from "expo-router";

import { View } from "react-native";

import { LibraryArtifactEditor } from "@/components/library/library-artifact-editor";
import { Text } from "@/components/ui/text";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function LibraryFileRoute() {
  const params = useLocalSearchParams<{ pathname?: string | string[] }>();
  const raw = params.pathname;
  const pathname =
    typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : undefined;

  if (!pathname) {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <Text variant="body" tone="muted">
          Missing file path.
        </Text>
      </View>
    );
  }

  return (
    <RequireSignedIn>
      <LibraryArtifactEditor pathname={pathname} />
    </RequireSignedIn>
  );
}
