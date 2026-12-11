import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import {
  listWikiRevisions,
  restoreWikiRevision,
  type WikiRevisionDto,
} from "@/src/wiki-client";

function formatWhen(iso: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function simpleDiff(previous: string, next: string): string {
  if (previous === next) return "(unchanged)";
  const prevLines = previous.split("\n");
  const nextLines = next.split("\n");
  const max = Math.max(prevLines.length, nextLines.length);
  const out: string[] = [];
  for (let i = 0; i < max; i += 1) {
    const a = prevLines[i];
    const b = nextLines[i];
    if (a === b) continue;
    if (a !== undefined && b === undefined) out.push(`- ${a}`);
    else if (a === undefined && b !== undefined) out.push(`+ ${b}`);
    else {
      out.push(`- ${a}`);
      out.push(`+ ${b}`);
    }
    if (out.length > 40) {
      out.push("…");
      break;
    }
  }
  return out.length > 0 ? out.join("\n") : "(content changed)";
}

/** Revision list + restore for a wiki page. */
export function WikiHistorySheet({
  open,
  onClose,
  pageId,
  onRestored,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly pageId: string | null;
  readonly onRestored: () => void;
}) {
  const [revisions, setRevisions] = useState<WikiRevisionDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!open || !pageId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void listWikiRevisions(pageId)
      .then((list) => {
        if (cancelled) return;
        setRevisions([...list]);
        setSelectedId(list[0]?.id ?? null);
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(
          cause instanceof Error ? cause.message : "Failed to load history.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, pageId]);

  const selected = useMemo(
    () => revisions.find((row) => row.id === selectedId) ?? null,
    [revisions, selectedId],
  );

  const previous = useMemo(() => {
    if (!selected) return null;
    const index = revisions.findIndex((row) => row.id === selected.id);
    return index >= 0 && index < revisions.length - 1
      ? revisions[index + 1]!
      : null;
  }, [revisions, selected]);

  const diffText = useMemo(() => {
    if (!selected) return "";
    const prevBody = previous?.markdown ?? "";
    const prevTitle = previous?.title ?? "";
    const titleDiff =
      prevTitle === selected.title
        ? ""
        : `Title: ${prevTitle || "(none)"} → ${selected.title}\n\n`;
    return `${titleDiff}${simpleDiff(prevBody, selected.markdown)}`;
  }, [previous, selected]);

  const restore = async () => {
    if (!pageId || !selected || restoring) return;
    setRestoring(true);
    setError(null);
    try {
      await restoreWikiRevision(pageId, selected.id);
      onRestored();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Failed to restore revision.",
      );
    } finally {
      setRestoring(false);
    }
  };

  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title="History"
      snapPoints={["half", "full"]}
    >
      <View className="gap-3">
        {loading ? (
          <ActivityIndicator />
        ) : error ? (
          <Text variant="secondary" tone="destructive" accessibilityRole="alert">
            {error}
          </Text>
        ) : revisions.length === 0 ? (
          <EmptyState text="No revisions yet." className="px-0" />
        ) : (
          <>
            <View className="gap-1">
              {revisions.map((row) => {
                const active = row.id === selectedId;
                return (
                  <Pressable
                    key={row.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSelectedId(row.id)}
                    className={`rounded-xl px-3 py-3 active:opacity-80 ${
                      active ? "bg-muted" : "bg-card"
                    }`}
                  >
                    <Text variant="label">
                      v{row.version} · {row.actor}
                    </Text>
                    <Text variant="secondary" numberOfLines={1}>
                      {row.title} · {formatWhen(row.createdAt)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {selected ? (
              <View className="gap-2 rounded-xl bg-card px-3 py-3">
                <Text variant="secondary" weight="medium">
                  Changes vs previous
                </Text>
                <Text variant="caption" className="font-mono">
                  {diffText}
                </Text>
                <Button
                  label="Restore this version"
                  loading={restoring}
                  loadingLabel="Restoring…"
                  accessibilityLabel="Restore this revision"
                  onPress={() => void restore()}
                  className="mt-1"
                />
              </View>
            ) : null}
          </>
        )}
      </View>
    </PlatformSheet>
  );
}
