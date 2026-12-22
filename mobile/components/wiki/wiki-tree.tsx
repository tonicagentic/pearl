import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  PlusIcon,
  RotateCcwIcon,
  SparklesIcon,
  Trash2Icon,
} from "@/components/ui/icons";

import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type { WikiPageMetaDto } from "@/src/wiki-client";

type TreeNode = WikiPageMetaDto & {
  readonly children: TreeNode[];
};

function buildTree(pages: readonly WikiPageMetaDto[]): TreeNode[] {
  if (!Array.isArray(pages)) return [];
  const byParent = new Map<string | null, WikiPageMetaDto[]>();
  for (const page of pages) {
    const list = byParent.get(page.parentId) ?? [];
    list.push(page);
    byParent.set(page.parentId, list);
  }
  for (const list of byParent.values()) {
    list.sort(
      (a, b) =>
        a.sortIndex - b.sortIndex || a.createdAt.localeCompare(b.createdAt),
    );
  }
  const walk = (parentId: string | null): TreeNode[] =>
    (byParent.get(parentId) ?? []).map((page) => ({
      ...page,
      children: walk(page.id),
    }));
  return walk(null);
}

function TreeRow({
  node,
  depth,
  readOnly,
  onSelect,
  onCreateChild,
  onDelete,
}: {
  readonly node: TreeNode;
  readonly depth: number;
  readonly readOnly: boolean;
  readonly onSelect: (id: string) => void;
  readonly onCreateChild: (parentId: string) => void;
  readonly onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const hasChildren = node.children.length > 0;

  return (
    <View>
      <View
        className="min-h-11 flex-row items-center rounded-xl"
        style={{ paddingLeft: Math.min(depth, 5) * 14 }}
      >
        <Pressable
          accessibilityRole="button"
          accessible={hasChildren}
          disabled={!hasChildren}
          accessibilityLabel={`${open ? "Collapse" : "Expand"} ${node.title}`}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((value) => !value)}
          className="size-11 items-center justify-center rounded-lg active:bg-muted"
        >
          {hasChildren ? (
            <Icon
              as={open ? ChevronDownIcon : ChevronRightIcon}
              className="size-4 text-muted-foreground"
            />
          ) : (
            <View className="size-4" />
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={node.title}
          onPress={() => onSelect(node.id)}
          className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2 rounded-lg px-1 active:opacity-70"
        >
          <Icon
            as={node.pageKind === "instruction" ? SparklesIcon : FileTextIcon}
            className="size-4 shrink-0 text-muted-foreground"
          />
          <Text variant="body" className="min-w-0 flex-1" numberOfLines={1}>
            {node.title}
          </Text>
          {node.pageKind === "instruction" ? (
            <View className="rounded-full bg-primary/10 px-2 py-0.5">
              <Text variant="caption" tone="primary" weight="medium">
                Instruction
              </Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add subpage to ${node.title}`}
          disabled={readOnly}
          onPress={() => onCreateChild(node.id)}
          className="size-11 items-center justify-center rounded-lg active:bg-muted disabled:opacity-40"
        >
          <Icon as={PlusIcon} className="size-4 text-muted-foreground" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Move ${node.title} to trash`}
          disabled={readOnly}
          onPress={() => onDelete(node.id)}
          className="size-11 items-center justify-center rounded-lg active:bg-muted disabled:opacity-40"
        >
          <Icon as={Trash2Icon} className="size-4 text-muted-foreground" />
        </Pressable>
      </View>
      {open && hasChildren
        ? node.children.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              readOnly={readOnly}
              onCreateChild={onCreateChild}
              onDelete={onDelete}
              onSelect={onSelect}
            />
          ))
        : null}
    </View>
  );
}

/** Nested wiki page list for the hub, or a flat trash restore list. */
export function WikiTree({
  pages,
  readOnly = false,
  trashMode,
  onSelect,
  onCreateChild,
  onDelete,
  onRestore,
}: {
  readonly pages: readonly WikiPageMetaDto[];
  readonly trashMode: boolean;
  readonly readOnly?: boolean;
  readonly onSelect: (id: string) => void;
  readonly onCreateChild: (parentId: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onRestore: (id: string) => void;
}) {
  const tree = useMemo(() => buildTree(pages), [pages]);

  if (pages.length === 0) {
    return (
      <EmptyState
        text={trashMode ? "Trash is empty." : "No pages yet."}
        className="px-1"
      />
    );
  }

  if (trashMode) {
    return (
      <View className="gap-1">
        {pages.map((page) => (
          <View
            key={page.id}
            className="min-h-11 flex-row items-center gap-2 rounded-xl px-2"
          >
            <Icon
              as={FileTextIcon}
              className="size-4 shrink-0 text-muted-foreground"
            />
            <Text variant="body" className="min-w-0 flex-1" numberOfLines={1}>
              {page.title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Restore ${page.title}`}
              disabled={readOnly}
              onPress={() => onRestore(page.id)}
              className="min-h-11 flex-row items-center gap-1 rounded-lg px-2 active:bg-muted disabled:opacity-40"
            >
              <Icon
                as={RotateCcwIcon}
                className="size-3.5 text-muted-foreground"
              />
              <Text variant="secondary" weight="medium">
                Restore
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View>
      {tree.map((node) => (
        <TreeRow
          key={node.id}
          node={node}
          depth={0}
          readOnly={readOnly}
          onCreateChild={onCreateChild}
          onDelete={onDelete}
          onSelect={onSelect}
        />
      ))}
    </View>
  );
}

/** Subpage links under the open editor page. */
export function WikiChildLinks({
  pages,
  parentId,
  onSelect,
  onCreateChild,
}: {
  readonly pages: readonly WikiPageMetaDto[];
  readonly parentId: string;
  readonly onSelect: (id: string) => void;
  readonly onCreateChild: (parentId: string) => void;
}) {
  const children = useMemo(
    () =>
      pages
        .filter((page) => page.parentId === parentId)
        .sort(
          (a, b) =>
            a.sortIndex - b.sortIndex ||
            a.createdAt.localeCompare(b.createdAt),
        ),
    [pages, parentId],
  );

  return (
    <View className="mt-8 gap-3 border-t border-border pt-6">
      <View className="flex-row items-center justify-between">
        <Text variant="secondary" weight="medium">
          Subpages
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add subpage"
          onPress={() => onCreateChild(parentId)}
          className="min-h-11 flex-row items-center gap-1 rounded-lg px-2 active:bg-muted"
        >
          <Icon as={PlusIcon} className="size-3.5 text-muted-foreground" />
          <Text variant="secondary" weight="medium">
            Add
          </Text>
        </Pressable>
      </View>
      {children.length === 0 ? (
        <EmptyState text="No subpages." className="px-0 py-1" />
      ) : (
        <View className="gap-1">
          {children.map((child) => (
            <Pressable
              key={child.id}
              accessibilityRole="button"
              accessibilityLabel={child.title}
              onPress={() => onSelect(child.id)}
              className="min-h-11 flex-row items-center gap-2 rounded-lg px-1 active:opacity-70"
            >
              <Icon
                as={FileTextIcon}
                className="size-4 text-muted-foreground"
              />
              <Text variant="body" className="min-w-0 flex-1" numberOfLines={1}>
                {child.title}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
