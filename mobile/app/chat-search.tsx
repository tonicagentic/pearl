import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { SearchIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usePearlDrawer } from "@/components/navigation/drawer-context";
import { SearchDock } from "@/components/search/search-dock";
import { EmptyState } from "@/components/ui/empty-state";
import { Text } from "@/components/ui/text";
import {
  searchChats,
  type ChatSearchHit,
} from "@/src/chats-client";
import { usePearlScreenBackground } from "@/src/navigation-theme";

const SEARCH_DEBOUNCE_MS = 250;
const DOCK_CLEARANCE = 72;

/**
 * Full-screen chat search as a root fullScreenModal. Prefer a stack route over
 * an RN Modal so Liquid Glass toolbar buttons cannot bleed through.
 */
export default function ChatSearchScreen() {
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const { onSelectChatFromDrawer } = usePearlDrawer();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<readonly ChatSearchHit[] | null>(null);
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
      void searchChats(trimmed)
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
            title="Search chats"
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
              <EmptyState text="No chats match" className="px-0 py-8" />
            ) : null}
            {(hits ?? []).map((hit) => (
              <Pressable
                key={hit.id}
                accessibilityRole="button"
                accessibilityLabel={hit.title}
                className="border-b border-border/60 py-3.5 active:opacity-70"
                onPress={() => {
                  dismiss();
                  requestAnimationFrame(() => {
                    void onSelectChatFromDrawer(hit.id);
                  });
                }}
              >
                <Text variant="label" numberOfLines={1}>
                  {hit.title}
                </Text>
                {hit.snippet ? (
                  <Text
                    variant="secondary"
                    numberOfLines={2}
                    className="mt-1 opacity-80"
                  >
                    {hit.snippet}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>

      <SearchDock
        value={query}
        onChangeText={setQuery}
        onDismiss={dismiss}
        placeholder="Search"
        accessibilityLabel="Search chats"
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
