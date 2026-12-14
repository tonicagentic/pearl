import { useCallback, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { PlusIcon } from "@/components/ui/icons";
import { LibraryHubBody } from "@/components/library/library-hub-body";
import { parseKindParam, type LibraryCreateNoteBind } from "@/components/library/library-format";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import { useStackSearch } from "@/src/use-stack-search";
import { useNetworkStatus } from "@/src/network-status";

/** Principal Library: documents, durable files/images, quotes, and templates. */
export function LibraryScreen({
  leading = "drawer",
}: {
  readonly leading?: "drawer" | "back";
} = {}) {
  const params = useLocalSearchParams<{ kind?: string | string[] }>();
  const search = useStackSearch();
  const { offline } = useNetworkStatus();
  const backgroundColor = usePearlScreenBackground();
  const [createBind, setCreateBind] = useState<LibraryCreateNoteBind | null>(
    null,
  );

  const onCreateNoteBind = useCallback((bind: LibraryCreateNoteBind) => {
    setCreateBind(bind);
  }, []);

  return (
    <ScreenChrome
      title="Library"
      leading={leading}
      actions={[
        {
          label: "New document",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: () => createBind?.createNote(),
          disabled: offline || !createBind || createBind.creatingNote,
        },
      ]}
      search={{
        placeholder: "Search library",
        hideWhenScrolling: true,
        autoCapitalize: "none",
        onChangeText: search.onChangeText,
        onCancelButtonPress: search.onCancelButtonPress,
      }}
    >
      <View style={{ flex: 1, backgroundColor }}>
        <LibraryHubBody
          scrollable
          searchActive={search.active}
          searchQuery={search.query}
          initialKind={parseKindParam(params.kind)}
          onCreateNoteBind={onCreateNoteBind}
          contentBottom={hubListContentBottom({ withFab: false })}
        />
      </View>
    </ScreenChrome>
  );
}