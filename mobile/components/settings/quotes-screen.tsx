import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { formatLibraryListDate } from "@/components/library/library-format";
import { QuoteEditor } from "@/components/settings/quote-editor";
import { useSettingsModalChrome } from "@/components/settings/settings-modal-chrome";
import { useSavedQuotes } from "@/components/settings/use-saved-quotes";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { BookmarkIcon, EllipsisIcon } from "@/components/ui/icons";
import { LoadingCenter } from "@/components/ui/loading-center";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SettingsCard } from "@/components/ui/settings-card";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import { useActiveChatActions } from "@/src/chat-context";
import { useNetworkStatus } from "@/src/network-status";
import { setPendingQuoteScroll } from "@/src/pending-quote-scroll";
import { queryErrorMessage } from "@/src/query-client";
import type { QuoteDto } from "@/src/quotes-client";
import { tabOwnedHref } from "@/src/tab-owned-href";

export function QuotesScreen({ initialItem }: { readonly initialItem?: string }) {
  const { setHeaderAction } = useSettingsModalChrome();
  const { selectChat } = useActiveChatActions();
  const { offline } = useNetworkStatus();
  const quotes = useSavedQuotes();
  const [editor, setEditor] = useState<QuoteDto | null>();
  const [opening, setOpening] = useState<string>();
  const [openError, setOpenError] = useState<string>();
  const [search, setSearch] = useState("");
  const needle = useDeferredValue(search).trim().toLowerCase();

  useFocusEffect(
    useCallback(() => {
      setHeaderAction({
        icon: "plus",
        accessibilityLabel: "New quote",
        onPress: () => setEditor(null),
      });
      return () => setHeaderAction(null);
    }, [setHeaderAction]),
  );

  const rows = useMemo(() => {
    const matches = (quotes.data ?? []).filter((quote) =>
      !needle || quote.text.toLowerCase().includes(needle) ||
      quote.chatTitle?.toLowerCase().includes(needle),
    );
    // Pin the deep-linked result without reordering the shared query.
    const index = matches.findIndex((quote) => quote.id === initialItem);
    if (index > 0) matches.unshift(...matches.splice(index, 1));
    return matches;
  }, [initialItem, needle, quotes.data]);

  const openQuote = async (quote: QuoteDto) => {
    if (!quote.chatId) {
      setEditor(quote);
      return;
    }
    if (opening) return;
    setOpening(quote.id);
    setOpenError(undefined);
    try {
      if (!(await selectChat(quote.chatId))) {
        setOpenError(offline ? "This chat isn’t saved on this device." : "Could not open this chat.");
        return;
      }
      setPendingQuoteScroll(quote.messageId
        ? { chatId: quote.chatId, messageId: quote.messageId }
        : null);
      // Pop the root Settings modal, including Account if it was on the stack.
      router.dismissTo(tabOwnedHref("/") as never);
    } catch {
      setPendingQuoteScroll(null);
      setOpenError("Could not open this chat.");
    } finally {
      setOpening(undefined);
    }
  };

  const loadError = !offline && quotes.error;
  return (
    <SafeAreaView style={{ flex: 1 }} edges={["left", "right"]}>
      <SearchField
        containerClassName="mx-4 mt-3 mb-2"
        accessibilityLabel="Search quotes"
        placeholder="Search quotes"
        value={search}
        onChangeText={setSearch}
      />
      <OfflineBanner compact />
      {loadError ? (
        <RetryBanner
          className="mx-4 my-2"
          message={queryErrorMessage(loadError, "Could not load quotes.")}
          onPress={() => void quotes.refetch()}
        />
      ) : null}
      {openError ? (
        <Text variant="secondary" tone="destructive" accessibilityRole="alert" className="mx-5 my-2">
          {openError}
        </Text>
      ) : null}
      <FlatList
        key={initialItem}
        data={rows}
        keyExtractor={(quote) => quote.id}
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 10 }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        refreshing={quotes.isRefetching}
        onRefresh={offline ? undefined : () => void quotes.refetch()}
        ListEmptyComponent={
          quotes.isPending && !offline ? <LoadingCenter /> : loadError ? undefined : needle ? (
            <EmptyState text="No matching quotes." />
          ) : (
            <EmptyState
              icon={BookmarkIcon}
              title={offline ? "No quotes saved on this device" : "No saved quotes"}
              description="Bookmark a passage in chat or tap + to add a quote."
            />
          )
        }
        renderItem={({ item }) => {
          const selected = item.id === initialItem;
          const source = item.chatTitle || (item.chatId ? "Open chat" : null);
          const subtitle = [formatLibraryListDate(item.createdAt), source].filter(Boolean).join(" · ");
          return (
            <SettingsCard>
              <View className={selected ? "flex-row bg-primary/10" : "flex-row"}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected, busy: opening === item.id }}
                  accessibilityHint={item.chatId ? "Opens the source chat" : "Edits this quote"}
                  className="min-w-0 flex-1 gap-1.5 py-3.5 pl-4 active:opacity-70"
                  onPress={() => void openQuote(item)}
                  onLongPress={() => setEditor(item)}
                >
                  <Text variant="body" numberOfLines={selected ? undefined : 5}>{item.text}</Text>
                  <Text variant="secondary" tone="muted" numberOfLines={1}>
                    {opening === item.id ? "Opening chat…" : subtitle}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Quote options"
                  accessibilityHint="Edit or delete this quote"
                  className="size-12 items-center justify-center active:opacity-70"
                  onPress={() => setEditor(item)}
                >
                  <Icon as={EllipsisIcon} className="size-5 text-muted-foreground" />
                </Pressable>
              </View>
            </SettingsCard>
          );
        }}
      />
      {editor !== undefined ? (
        <QuoteEditor quote={editor} onClose={() => setEditor(undefined)} />
      ) : null}
    </SafeAreaView>
  );
}
