import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import {
  BookOpenIcon,
  FileTextIcon,
  FolderKanbanIcon,
  ListTodoIcon,
  MessageSquareIcon,
  QuoteIcon,
  SearchIcon,
  TargetIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usePearlDrawer } from "@/components/navigation/drawer-context";
import { SearchDock } from "@/components/search/search-dock";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import {
  searchWorkspace,
  type GlobalSearchHit,
  type GlobalSearchKind,
} from "@/src/search-client";

const SEARCH_DEBOUNCE_MS = 220;
const DOCK_CLEARANCE = 72;

const KIND_META: Record<
  GlobalSearchKind,
  { readonly label: string; readonly icon: LucideIcon }
> = {
  chat: { label: "Chat", icon: MessageSquareIcon },
  project: { label: "Project", icon: FolderKanbanIcon },
  goal: { label: "Goal", icon: TargetIcon },
  task: { label: "Task", icon: ListTodoIcon },
  note: { label: "Document", icon: FileTextIcon },
  wiki: { label: "Wiki", icon: BookOpenIcon },
  quote: { label: "Quote", icon: QuoteIcon },
};

/**
 * Full-screen universal workspace search as a root fullScreenModal.
 * Searches Chats, Projects, Goals, Tasks, Documents, Encrypted Wiki, and Quotes.
 */
export default function ChatSearchScreen() {
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const { closeDrawer, onSelectChatFromDrawer } = usePearlDrawer();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<readonly GlobalSearchHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchGen = useRef(0);
  const trimmed = query.trim();
  const active = trimmed.length > 0;

  const dismiss = useCallback(() => {
    setQuery("");
    if (router.canDismiss()) {
      router.dismiss();
      return;
    }
    router.back();
  }, []);

  const openHit = useCallback(
    (hit: GlobalSearchHit) => {
      dismiss();
      requestAnimationFrame(() => {
        if (hit.kind === "chat") {
          void onSelectChatFromDrawer(hit.id);
          return;
        }
        closeDrawer();
        router.navigate(hit.mobileHref as never);
      });
    },
    [closeDrawer, dismiss, onSelectChatFromDrawer],
  );

  useEffect(() => {
    if (!active) {
      searchGen.current += 1;
      setHits(null);
      setLoading(false);
      setError(null);
      return;
    }

    const gen = ++searchGen.current;
    setLoading(true);
    const timer = setTimeout(() => {
      void searchWorkspace(trimmed)
        .then((next) => {
          if (gen !== searchGen.current) return;
          setHits(next);
          setError(null);
        })
        .catch(() => {
          if (gen !== searchGen.current) return;
          setHits([]);
          setError("Could not search. Check your connection.");
        })
        .finally(() => {
          if (gen !== searchGen.current) return;
          setLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [active, trimmed]);

  return (
    <View className="flex-1" style={{ backgroundColor }}>
      <View
        className="flex-1"
        style={{
          paddingTop: Math.max(insets.top, 12) + 8,
        }}
      >
        {!active ? (
          <EmptyState
            icon={SearchIcon}
            title="Search Pearl"
            description="Chats, projects, goals, tasks, documents, wiki, and quotes."
            variant="fullscreen"
            className="pb-32"
          />
        ) : (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: 20,
              paddingBottom: DOCK_CLEARANCE + Math.max(insets.bottom, 12),
            }}
          >
            {loading && hits == null ? <SearchSkeleton /> : null}
            {error ? (
              <Text
                variant="body"
                tone="destructive"
                className="py-4"
                accessibilityRole="alert"
              >
                {error}
              </Text>
            ) : null}
            {!loading && !error && hits && hits.length === 0 ? (
              <EmptyState text="No matches found" className="px-0 py-8" />
            ) : null}
            {(hits ?? []).map((hit) => {
              const meta = KIND_META[hit.kind];
              return (
                <Pressable
                  key={`${hit.kind}-${hit.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${meta.label}: ${hit.title}`}
                  className="flex-row items-start gap-3 border-b border-border/60 py-3.5 active:opacity-70"
                  onPress={() => openHit(hit)}
                >
                  <View className="mt-0.5 size-8 items-center justify-center rounded-lg bg-muted">
                    <Icon
                      as={meta.icon}
                      className="size-4 text-muted-foreground"
                    />
                  </View>
                  <View className="min-w-0 flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text
                        variant="label"
                        numberOfLines={1}
                        className="min-w-0 flex-1"
                      >
                        {hit.title}
                      </Text>
                      <Text
                        variant="caption"
                        tone="muted"
                        className="shrink-0"
                      >
                        {meta.label}
                      </Text>
                    </View>
                    {hit.snippet ? (
                      <Text
                        variant="secondary"
                        numberOfLines={2}
                        className="mt-1 opacity-80"
                      >
                        {hit.snippet}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      <SearchDock
        value={query}
        onChangeText={setQuery}
        onDismiss={dismiss}
        placeholder="Search Pearl…"
        accessibilityLabel="Search workspace"
        autoFocus
      />
    </View>
  );
}

function SearchSkeleton() {
  return (
    <View className="gap-4 pt-2">
      {[0, 1, 2, 3, 4].map((index) => (
        <View key={index} className="flex-row items-center gap-3">
          <View className="size-9 rounded-[10px] bg-muted" />
          <View className="flex-1 gap-2">
            <View
              className="h-3 rounded-md bg-muted"
              style={{ width: index % 2 === 0 ? "72%" : "54%" }}
            />
            <View
              className="h-2.5 rounded-md bg-muted"
              style={{ width: index % 2 === 0 ? "90%" : "78%" }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
