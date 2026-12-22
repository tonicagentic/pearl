import { useState } from "react";
import { Pressable, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import { MAX_QUOTE_LENGTH } from "../../../lib/library/quote-text";
import { SettingsEditSheet } from "@/components/settings/settings-edit-sheet";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { queryKeys } from "@/src/query-client";
import {
  createQuote,
  deleteQuote,
  publishQuotes,
  updateQuote,
  type QuoteDto,
} from "@/src/quotes-client";

export function QuoteEditor({ quote, onClose }: {
  readonly quote: QuoteDto | null;
  readonly onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(quote?.text ?? "");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    try {
      // The client writes to the offline queue first. Publish only successful
      // changes so the profile count and open chat highlights stay in sync.
      const current = () => client.getQueryData<readonly QuoteDto[]>(queryKeys.quotes) ?? [];
      if (confirming && quote) {
        await deleteQuote(quote.id);
        publishQuotes(client, current().filter((row) => row.id !== quote.id));
      } else if (quote) {
        const edited = await updateQuote(quote, draft);
        publishQuotes(client, current().map((row) => row.id === edited.id ? edited : row));
      } else {
        const created = await createQuote({ text: draft });
        publishQuotes(client, [created, ...current().filter((row) => row.id !== created.id)]);
      }
      void client.invalidateQueries({ queryKey: queryKeys.quotes });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update quotes.");
      setSaving(false);
    }
  };

  return (
    <SettingsEditSheet
      open
      title={confirming ? "Delete quote?" : quote ? "Edit quote" : "New quote"}
      onClose={onClose}
      footer={
        <View className="gap-3">
          {error ? <Text tone="destructive" accessibilityRole="alert">{error}</Text> : null}
          <Button
            label={confirming ? "Delete" : "Save"}
            variant={confirming ? "destructive" : "primary"}
            disabled={!confirming && !draft.trim()}
            loading={saving}
            onPress={save}
          />
          {confirming ? (
            <Button label="Cancel" variant="quiet" disabled={saving} onPress={() => setConfirming(false)} />
          ) : quote ? (
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              className="items-center py-3 active:opacity-70"
              onPress={() => setConfirming(true)}
            >
              <Text tone="destructive" weight="medium">Delete quote</Text>
            </Pressable>
          ) : null}
        </View>
      }
    >
      {confirming ? (
        <Text numberOfLines={5}>{quote?.text}</Text>
      ) : (
        <TextField
          accessibilityLabel="Quote text"
          placeholder="Quote text"
          value={draft}
          autoFocus={!quote}
          editable={!saving}
          multiline
          maxLength={MAX_QUOTE_LENGTH}
          style={{ height: 160 }}
          onChangeText={setDraft}
        />
      )}
    </SettingsEditSheet>
  );
}
