import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { CharacterEditor } from "@/components/pearl-character/character-editor";
import { RequireSignedIn } from "@/src/require-signed-in";

function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/settings");
}

export default function CharacterRoute() {
  return (
    <RequireSignedIn>
      <SafeAreaView edges={["bottom", "left", "right"]} style={{ flex: 1 }}>
        <CharacterEditor onSave={close} onCancel={close} />
      </SafeAreaView>
    </RequireSignedIn>
  );
}
