"use client";

import {
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { WikiPageMetaDto } from "@/lib/db/wiki";

type TreeNode = WikiPageMetaDto & {
  readonly children: TreeNode[];
};

function buildTree(pages: readonly WikiPageMetaDto[]): TreeNode[] {
  const byParent = new Map<string | null, WikiPageMetaDto[]>();
  for (const page of pages) {
    const list = byParent.get(page.parentId) ?? [];
    list.push(page);
    byParent.set(page.parentId, list);
  }
  for (const list of byParent.values()) {
    list.sort(
      (a, b) =>
        a.sortIndex - b.sortIndex ||
        a.createdAt.localeCompare(b.createdAt),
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
  activeId,
  onSelect,
  onCreateChild,
  onDelete,
}: {
  readonly node: TreeNode;
  readonly depth: number;
  readonly activeId: string | null;
  readonly onSelect: (id: string) => void;
  readonly onCreateChild: (parentId: string) => void;
  readonly onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const active = activeId === node.id;
  const hasChildren = node.children.length > 0;

  return (
    <div>
      <div
        className={cn(
          "group flex h-8 items-center gap-0.5 rounded-md pr-1 text-sm transition-colors",
          active
            ? "bg-muted/60 text-foreground"
            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
        )}
        style={{ paddingLeft: 6 + depth * 12 }}
      >
        <button
          className="flex size-5 shrink-0 items-center justify-center rounded hover:bg-muted"
          onClick={() => setOpen((value) => !value)}
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
        >
          {hasChildren ? (
            open ? (
              <ChevronDownIcon className="size-3.5" />
            ) : (
              <ChevronRightIcon className="size-3.5" />
            )
          ) : (
            <span className="size-3.5" />
          )}
        </button>
        <button
          className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left"
          onClick={() => onSelect(node.id)}
          type="button"
        >
          <FileTextIcon className="size-3.5 shrink-0 opacity-70" />
          <span className="truncate">{node.title}</span>
        </button>
        <button
          className="hidden size-6 shrink-0 items-center justify-center rounded opacity-0 hover:bg-muted group-hover:flex group-hover:opacity-100"
          onClick={() => onCreateChild(node.id)}
          type="button"
          title="Add subpage"
          aria-label="Add subpage"
        >
          <PlusIcon className="size-3.5" />
        </button>
        <button
          className="hidden size-6 shrink-0 items-center justify-center rounded opacity-0 hover:bg-muted group-hover:flex group-hover:opacity-100"
          onClick={() => onDelete(node.id)}
          type="button"
          title="Move to trash"
          aria-label="Move to trash"
        >
          <Trash2Icon className="size-3.5" />
        </button>
      </div>
      {open && hasChildren
        ? node.children.map((child) => (
            <TreeRow
              activeId={activeId}
              depth={depth + 1}
              key={child.id}
              node={child}
              onCreateChild={onCreateChild}
              onDelete={onDelete}
              onSelect={onSelect}
            />
          ))
        : null}
    </div>
  );
}

export function WikiTree({
  pages,
  activeId,
  trashMode,
  onSelect,
  onCreateRoot,
  onCreateChild,
  onDelete,
  onRestore,
}: {
  readonly pages: readonly WikiPageMetaDto[];
  readonly activeId: string | null;
  readonly trashMode: boolean;
  readonly onSelect: (id: string) => void;
  readonly onCreateRoot: () => void;
  readonly onCreateChild: (parentId: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onRestore: (id: string) => void;
}) {
  const tree = useMemo(() => buildTree(pages), [pages]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 px-2 pb-2">
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {trashMode ? "Trash" : "Pages"}
        </span>
        {!trashMode ? (
          <Button
            className="h-7 px-2"
            onClick={onCreateRoot}
            size="sm"
            type="button"
            variant="ghost"
          >
            <PlusIcon className="size-3.5" />
            New
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {tree.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">
            {trashMode ? "Trash is empty." : "No pages yet."}
          </p>
        ) : trashMode ? (
          pages.map((page) => (
            <div
              className="group flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted/40"
              key={page.id}
            >
              <span className="min-w-0 flex-1 truncate">{page.title}</span>
              <Button
                className="h-7 px-2 opacity-0 group-hover:opacity-100"
                onClick={() => onRestore(page.id)}
                size="sm"
                type="button"
                variant="ghost"
              >
                Restore
              </Button>
            </div>
          ))
        ) : (
          tree.map((node) => (
            <TreeRow
              activeId={activeId}
              depth={0}
              key={node.id}
              node={node}
              onCreateChild={onCreateChild}
              onDelete={onDelete}
              onSelect={onSelect}
            />
          ))
        )}
      </div>
    </div>
  );
}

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
    <div className="mt-10 border-t pt-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-medium text-muted-foreground">Subpages</h2>
        <Button
          className="h-7 px-2"
          onClick={() => onCreateChild(parentId)}
          size="sm"
          type="button"
          variant="ghost"
        >
          <PlusIcon className="size-3.5" />
          Add
        </Button>
      </div>
      {children.length === 0 ? (
        <p className="text-sm text-muted-foreground">No subpages.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {children.map((child) => (
            <li key={child.id}>
              <button
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/50"
                onClick={() => onSelect(child.id)}
                type="button"
              >
                <FileTextIcon className="size-3.5 opacity-70" />
                <span className="truncate">{child.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
