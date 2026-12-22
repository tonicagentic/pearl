import { useState } from "react";
import { ActionSheetIOS, Platform, Pressable, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  CheckIcon, ChevronLeftIcon, ChevronRightIcon, FolderIcon, type LucideIcon,
} from "@/components/ui/icons";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { byName, folderPath, type BrowserEntry, type Folder } from "./file-browser";
import { fileFilterLabels, type FileFilter, type ScopeFilter } from "./library-format";

type Choice = {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  selected?: boolean;
  destructive?: boolean;
};

function Option({ label, onPress, icon, selected, destructive }: Choice) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className="min-h-12 flex-row items-center gap-3 rounded-xl px-2 py-2 active:bg-muted"
    >
      {icon ? <Icon as={icon} size={20} className={destructive ? "text-destructive" : "text-foreground"} /> : null}
      <Text className="flex-1" tone={destructive ? "destructive" : "default"}>{label}</Text>
      {selected ? <Icon as={CheckIcon} size={18} className="text-foreground" /> : null}
    </Pressable>
  );
}

/** Android Alert truncates menus after three options. */
export function useFileMenu() {
  const [menu, setMenu] = useState<{ title: string; options: Choice[] } | null>(null);
  function showMenu(title: string, options: Choice[]) {
    if (Platform.OS !== "ios") {
      setMenu({ title, options });
      return;
    }
    const destructive = options.findIndex((item) => item.destructive);
    ActionSheetIOS.showActionSheetWithOptions({
      title,
      options: [...options.map((item) => item.label), "Cancel"],
      cancelButtonIndex: options.length,
      destructiveButtonIndex: destructive < 0 ? undefined : destructive,
    }, (index) => options[index]?.onPress());
  }
  const menuSheet = menu ? (
    <PlatformSheet open title={menu.title} onClose={() => setMenu(null)}>
      {menu.options.map((item) => (
        <Option key={item.label} {...item} onPress={() => {
          setMenu(null);
          item.onPress();
        }} />
      ))}
    </PlatformSheet>
  ) : null;
  return { showMenu, menuSheet };
}

export function FilterSheet({ filter, scope, projects, goals, onApply, onClose }: {
  filter: FileFilter;
  scope: ScopeFilter;
  projects: readonly { projectId: string; projectName: string }[];
  goals: readonly { goalId: string; title: string }[];
  onApply: (filter: FileFilter, scope: ScopeFilter) => void;
  onClose: () => void;
}) {
  const [type, setType] = useState(filter);
  const [link, setLink] = useState(scope);
  return (
    <PlatformSheet
      open title="Filter" onClose={onClose} snapPoints={["full"]}
      headerRight={<Button size="sm" label="Apply" onPress={() => onApply(type, link)} />}
    >
      <Option label="Clear filters" onPress={() => onApply("all", "all")} />
      <Text variant="secondary" weight="medium" className="mx-2 mt-3">Type</Text>
      {(Object.keys(fileFilterLabels) as FileFilter[]).map((key) => (
        <Option key={key} label={fileFilterLabels[key]} selected={type === key} onPress={() => setType(key)} />
      ))}
      <Text variant="secondary" weight="medium" className="mx-2 mt-4">Connections</Text>
      <Option label="All" selected={link === "all"} onPress={() => setLink("all")} />
      <Option label="Unlinked" selected={link === "unlinked"} onPress={() => setLink("unlinked")} />
      {projects.length > 0 ? <Text variant="secondary" weight="medium" className="mx-2 mt-4">Projects</Text> : null}
      {projects.map(({ projectId, projectName }) => (
        <Option
          key={projectId} label={projectName} onPress={() => setLink({ projectId })}
          selected={typeof link === "object" && "projectId" in link && link.projectId === projectId}
        />
      ))}
      {goals.length > 0 ? <Text variant="secondary" weight="medium" className="mx-2 mt-4">Goals</Text> : null}
      {goals.map(({ goalId, title }) => (
        <Option
          key={goalId} label={title} onPress={() => setLink({ goalId })}
          selected={typeof link === "object" && "goalId" in link && link.goalId === goalId}
        />
      ))}
    </PlatformSheet>
  );
}

export function FolderNameSheet({ name, onSave, onClose }: {
  name?: string;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [text, setText] = useState(name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const disabled = !text.trim() || text.trim() === name;
  async function save() {
    if (busy || disabled) return;
    setBusy(true);
    try {
      await onSave(text.trim());
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save folder.");
      setBusy(false);
    }
  }
  return (
    <PlatformSheet open title={name ? "Rename folder" : "New folder"} onClose={onClose} snapPoints={["half", "full"]}>
      <View className="gap-4 pt-3">
        <TextField
          autoFocus selectTextOnFocus returnKeyType="done"
          accessibilityLabel="Folder name" placeholder="Folder name" value={text}
          error={error} onSubmitEditing={save}
          onChangeText={(value) => { setText(value); setError(undefined); }}
        />
        <Button label={name ? "Rename" : "Create"} loading={busy} disabled={disabled} onPress={save} />
      </View>
    </PlatformSheet>
  );
}

export function MoveSheet({ row, folders, onMove, onClose }: {
  row: BrowserEntry;
  folders: ReadonlyMap<string, Folder>;
  onMove: (parentId: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Start at root and never enter the moving folder: descendants can't be picked.
  const children = [...folders.values()].filter((folder) =>
    folder.parentId === target && !(row.kind === "folder" && row.id === folder.id)
  ).sort(byName);
  const current = target ? folders.get(target) : undefined;
  const navigate = (id: string | null) => {
    setError(undefined);
    setTarget(id);
  };
  async function move() {
    setBusy(true);
    try {
      await onMove(target);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not move item.");
      setBusy(false);
    }
  }
  return (
    <PlatformSheet
      open title={`Move ${row.name}`} onClose={onClose} snapPoints={["half", "full"]}
      headerRight={
        <Button
          size="sm" label="Move here" loading={busy}
          disabled={row.parentId === target || (!!target && !current)} onPress={move}
        />
      }
      headerBottom={
        <Pressable
          accessibilityRole="button" disabled={!target || busy} onPress={() => navigate(current?.parentId ?? null)}
          className="mx-5 min-h-12 flex-row items-center gap-2"
        >
          <Icon as={target ? ChevronLeftIcon : FolderIcon} size={20} className="text-foreground" />
          <Text className="flex-1" weight="medium" numberOfLines={1} ellipsizeMode="head">
            {folderPath(folders, target)}
          </Text>
        </Pressable>
      }
    >
      {error ? <Text tone="destructive" className="mx-2 mb-2">{error}</Text> : null}
      {children.map((folder) => (
        <Pressable
          key={folder.id} disabled={busy} accessibilityRole="button" onPress={() => navigate(folder.id)}
          className="min-h-14 flex-row items-center gap-3 rounded-xl px-2 active:bg-muted"
        >
          <Icon as={FolderIcon} size={24} className="text-sky-500 dark:text-sky-400" />
          <Text className="flex-1" numberOfLines={1}>{folder.name}</Text>
          <Icon as={ChevronRightIcon} size={16} className="text-muted-foreground" />
        </Pressable>
      ))}
      {children.length === 0 ? (
        <Text variant="secondary" className="mx-2 py-3">
          {row.parentId === target ? "No other folders here." : "No subfolders."}
        </Text>
      ) : null}
    </PlatformSheet>
  );
}
