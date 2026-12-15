import { useState } from "react";
import { Modal, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { MAX_QUOTE_LENGTH } from "../../../lib/library/quote-text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { createQuote, publishQuotes, updateQuote, type QuoteDto } from "@/src/quotes-client";

export function LibraryQuoteEditor({ quote, onClose }: {
  readonly quote: QuoteDto | null;
  readonly onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(quote?.text ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    setSaving(true);
    try {
      const row = quote ? await updateQuote(quote, draft) : await createQuote({ text: draft });
      const current = client.getQueryData<QuoteDto[]>(["quotes"]) ?? [];
      publishQuotes(client, quote
        ? current.map((old) => old.id === row.id ? row : old)
        : [row, ...current.filter((old) => old.id !== row.id)]);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save quote.");
      setSaving(false);
    }
  };
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View className="flex-1 gap-4 bg-background px-5 pt-12">
        <TextField
          label={quote ? "Edit quote" : "New quote"}
          value={draft}
          autoFocus
          multiline
          maxLength={MAX_QUOTE_LENGTH}
          style={{ height: 180 }}
          onChangeText={setDraft}
          error={error}
        />
        <View className="flex-row justify-end gap-3">
          <Button size="inline" label="Cancel" variant="quiet" onPress={onClose} />
          <Button size="inline" label="Save" disabled={!draft.trim()} loading={saving} onPress={save} />
        </View>
      </View>
    </Modal>
  );
}
