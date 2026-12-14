import { useState } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { FileTreeNode } from "../../../../lib/chat/coder-receipt";
import { mono, threadDiffAdd, threadDiffRemove } from "./surfaces";

export type { FileTreeNode };

export function FileTree({
  nodes,
  visibleCount,
  totalAdditions,
  totalDeletions,
  className,
}: {
  readonly nodes: readonly FileTreeNode[];
  readonly visibleCount: number;
  readonly totalAdditions: number;
  readonly totalDeletions: number;
  readonly className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const files = nodes.slice(0, Math.max(0, visibleCount)).filter((n) => n.kind === "file");
  const fileCount = nodes.filter((n) => n.kind === "file").length;
  const collapsible = files.length > 3;
  const visible = collapsible && !expanded ? files.slice(0, 3) : files;

  return (
    <View className={cn("w-full gap-1", className)}>
      <View className="flex-row items-center gap-2">
        <Text variant="secondary" tone="default" weight="medium" className="flex-1">
          {fileCount} file{fileCount === 1 ? "" : "s"} changed
        </Text>
        <Text variant="caption" tone="default" className={cn(mono, threadDiffAdd)}>
          +{totalAdditions}
        </Text>
        <Text variant="caption" tone="default" className={cn(mono, threadDiffRemove)}>
          −{totalDeletions}
        </Text>
      </View>
      <View className="gap-1">
        {visible.map((node) => (
          <View
            key={node.path}
            className="flex-row items-center gap-2"
          >
            <Text
              variant="caption"
              numberOfLines={1}
              ellipsizeMode="middle"
              className={cn(mono, "min-w-0 flex-1")}
            >
              {node.path}
            </Text>
            {node.additions ? (
              <Text variant="caption" className={cn(mono, threadDiffAdd)}>
                +{node.additions}
              </Text>
            ) : null}
            {node.deletions ? (
              <Text variant="caption" className={cn(mono, threadDiffRemove)}>
                −{node.deletions}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      {collapsible ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          className="min-h-11 justify-center active:opacity-60"
        >
          <Text variant="secondary" tone="default" weight="medium">
            {expanded ? "Show fewer files" : `Show all ${files.length} files`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
