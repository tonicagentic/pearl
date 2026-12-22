import { Redirect, router, useLocalSearchParams } from "expo-router";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { LayoutTemplateIcon } from "@/components/ui/icons";
import { useFileFolders } from "@/src/file-folders";
import { parseKindParam, parseSingleParam, type FileFilter } from "./library-format";
import { LibraryHubBody } from "./library-hub-body";

type Props = {
  readonly leading?: "drawer" | "back";
  readonly onBack?: () => void;
};

export function LibraryScreen(props: Props = {}) {
  const params = useLocalSearchParams();
  const kind = parseKindParam(params.kind);
  const item = parseSingleParam(params.item);
  if (kind === "quotes") {
    return <Redirect href={{ pathname: "/settings/quotes", params: item ? { item } : {} }} />;
  }
  if (kind === "templates") return <Redirect href="/agent-directory" />;

  return (
    <FilesScreen
      {...props}
      key={JSON.stringify([params.folder, kind, item])}
      kind={kind}
      item={item}
      folderId={parseSingleParam(params.folder) || null}
      grid={params.view === "grid"}
      sortByDate={params.sort === "date"}
    />
  );
}

function FilesScreen({
  leading = "drawer",
  onBack,
  kind,
  item,
  folderId,
  grid,
  sortByDate,
}: Props & {
  kind: FileFilter;
  item?: string;
  folderId: string | null;
  grid: boolean;
  sortByDate: boolean;
}) {
  const model = useFileFolders();
  const current = model.folders.find((row) => row.id === folderId);
  return (
    <ScreenChrome
      title={current?.name ?? "Files"}
      leading={folderId ? "back" : leading}
      onBack={router.canGoBack() ? undefined : onBack}
      actions={[
        {
          label: "Templates",
          systemImage: "rectangle.3.group",
          icon: LayoutTemplateIcon,
          onPress: () => router.push("/agent-directory"),
        },
      ]}
    >
      <LibraryHubBody
        model={model}
        folderId={folderId}
        initialItem={item}
        initialKind={kind}
        initialGrid={grid}
        initialSort={sortByDate ? "date" : "name"}
      />
    </ScreenChrome>
  );
}